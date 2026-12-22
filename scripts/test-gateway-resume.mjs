import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import process from 'node:process'
import { ApplicationCommandType, GatewayCloseCodes, GatewayDispatchEvents, GatewayOpcodes, InteractionResponseType, InteractionType } from 'discord.js'
import { WebSocketServer } from 'ws'

const bot = { id: '100000000000000001', username: 'fixture', discriminator: '0000', avatar: null, bot: true }
const app = { id: bot.id, flags: 0 }
const user = { id: '100000000000000002', username: 'member', discriminator: '0000', avatar: null }

export async function testGatewayResume(deployment, env) {
  for (const scenario of [
    { closeCode: GatewayCloseCodes.DisallowedIntents },
    { drop: true, closeCode: GatewayCloseCodes.AuthenticationFailed },
    { invalidate: true, closeCode: GatewayCloseCodes.InvalidShard },
    { stall: 'startup' },
    { stall: 'resume' },
  ]) {
    await runGateway(deployment, env, scenario)
  }
  console.log('Gateway passed readiness, socket loss, resume, invalid session, fatal close and stalled connection tests.')
}

export async function checkProbes(url, ready) {
  for (const [probe, ok] of [['live', true], ['ready', ready]]) {
    const path = new URL(`/__discord-health/${probe}`, url)
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(path, { method, redirect: 'manual', signal: AbortSignal.timeout(3000) })
      assert.equal(response.status, ok ? 200 : 503, `${method} ${path} with ready=${ready}`)
      assert.match(response.headers.get('cache-control'), /no-store/)
      if (method === 'GET')
        assert.deepEqual(await response.json(), { ok })
      else
        assert.equal(await response.text(), '')
    }
  }
}

async function runGateway(deployment, env, { drop, invalidate, closeCode, stall }) {
  const exchanges = []
  const callbacks = []
  const session = 'loopback-session'
  const failed = Promise.withResolvers()
  const listening = Promise.withResolvers()
  const http = createServer((req, res) => handleRequest(req, res).catch(failed.reject))
  const gateway = new WebSocketServer({ server: http })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const origin = `127.0.0.1:${http.address().port}`
  const wsURL = `ws://${origin}`

  let sequence = 0
  let socket
  let identifiedSocket
  gateway.on('connection', (connection) => {
    socket = connection
    connection.send(JSON.stringify({ op: GatewayOpcodes.Hello, d: { heartbeat_interval: 1000 } }))
    connection.on('message', async (data) => {
      try {
        const { op, d } = JSON.parse(data)
        if (op === GatewayOpcodes.Heartbeat) {
          connection.send(JSON.stringify({ op: GatewayOpcodes.HeartbeatAck, d: null }))
        }
        else if (op === GatewayOpcodes.Identify) {
          const freshSession = invalidate && exchanges.length > 0
          assert.deepEqual(exchanges, freshSession ? ['identify', 'reply', 'resume'] : [], 're-identify only when a session is invalid')
          identifiedSocket = connection
          exchanges.push('identify')
          await checkProbes(await listening.promise, false)
          if (stall === 'startup')
            return
          dispatch(GatewayDispatchEvents.Ready, { v: 10, session_id: freshSession ? 'replacement' : session, resume_gateway_url: wsURL, user: bot, guilds: [], application: app })
          sendPing()
        }
        else if (op === GatewayOpcodes.Resume) {
          assert.deepEqual(exchanges, ['identify', 'reply'])
          assert.notEqual(connection, identifiedSocket, 'resume on a new WebSocket connection')
          assert.equal(d.session_id, session)
          assert.equal(d.seq, sequence)
          exchanges.push('resume')
          await checkProbes(await listening.promise, false)
          if (stall === 'resume')
            return
          if (invalidate) {
            connection.send(JSON.stringify({ op: GatewayOpcodes.InvalidSession, d: false }))
            return
          }
          dispatch(GatewayDispatchEvents.Resumed, {})
          sendPing()
        }
      }
      catch (error) {
        failed.reject(error)
      }
    })
  })
  function dispatch(event, data) {
    socket.send(JSON.stringify({ op: GatewayOpcodes.Dispatch, t: event, s: ++sequence, d: data }))
  }
  function sendPing() {
    // Discord.js derives the interaction deadline from its snowflake's timestamp.
    const id = String((BigInt(Date.now() - 1420070400000) << 22n) + BigInt(sequence))
    const token = `fixture-${sequence}`
    callbacks.push(`/api/v10/interactions/${id}/${token}/callback`)
    dispatch(GatewayDispatchEvents.InteractionCreate, {
      id,
      application_id: app.id,
      token,
      type: InteractionType.ApplicationCommand,
      version: 1,
      user,
      entitlements: [],
      authorizing_integration_owners: {},
      locale: 'en-US',
      data: { id: '100000000000000003', name: 'ping', type: ApplicationCommandType.ChatInput },
    })
  }
  async function handleRequest(req, res) {
    const path = new URL(req.url, 'http://localhost').pathname
    if (req.method === 'GET' && path === '/api/v10/gateway/bot') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ url: wsURL, shards: 1, session_start_limit: { total: 1000, remaining: 999, reset_after: 60000, max_concurrency: 1 } }))
      return
    }
    assert.equal(req.method, 'POST')
    assert.equal(path, callbacks.shift(), 'acknowledge the interaction that the gateway dispatched')
    const chunks = []
    for await (const chunk of req)
      chunks.push(chunk)
    const payload = JSON.parse(Buffer.concat(chunks).toString())
    assert.equal(payload.type, InteractionResponseType.ChannelMessageWithSource)
    assert.equal(payload.data.content, 'pong')
    res.writeHead(204).end()
    exchanges.push('reply')
    await checkProbes(await listening.promise, true)
    if (exchanges.length === 2) {
      if (drop)
        socket.terminate()
      else
        socket.send(JSON.stringify({ op: GatewayOpcodes.Reconnect, d: null }))
    }
    else {
      socket.close(closeCode, 'fixture fatal disconnect')
    }
  }

  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: deployment,
    env: {
      ...env,
      NODE_ENV: 'production',
      NITRO_HOST: '127.0.0.1',
      NITRO_PORT: '0',
      DISCORD_TOKEN: 'fixture-only',
      DISCORD_CLIENT_ID: bot.id,
      FIXTURE_RUNTIME_REPLY: 'pong',
      FIXTURE_DISCORD_API: `http://${origin}/api`,
      NUXT_DISCORD_SYNC: 'false',
      NUXT_DISCORD_GATEWAY_TIMEOUT: stall ? '3000' : '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      log += chunk
      const url = log.match(/Listening on (http:\/\/\S+)/)?.[1]
      if (url)
        listening.resolve(url)
    })
  }
  const closed = once(child, 'close')
  const timeout = setTimeout(() => failed.reject(new Error(`Timed out at ${exchanges.join(' → ')}.\n${log}`)), 20000)
  try {
    const [code, signal] = await Promise.race([closed, failed.promise])
    assert.deepEqual([code, signal], [1, null], log)
    if (closeCode) {
      assert.deepEqual(exchanges, ['identify', 'reply', 'resume', ...invalidate ? ['identify'] : [], 'reply'], log)
      assert.match(log, new RegExp(`Discord shard 0.*${closeCode}`))
      assert.doesNotMatch(log, /fixture fatal disconnect/)
    }
    else {
      assert.deepEqual(exchanges, stall === 'startup' ? ['identify'] : ['identify', 'reply', 'resume'], log)
      assert.match(log, /Discord gateway unavailable for 3000 ms/)
    }
  }
  finally {
    clearTimeout(timeout)
    if (child.exitCode === null && !child.signalCode)
      child.kill('SIGKILL')
    for (const ws of gateway.clients)
      ws.terminate()
    gateway.close()
    http.closeAllConnections()
    await Promise.all([closed, new Promise(resolve => http.close(resolve))])
  }
}
