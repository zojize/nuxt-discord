import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { signInDashboard } from '../test/fixtures/production/dashboard-login.mjs'
import { checkProbes, testGatewayResume } from './test-gateway-resume.mjs'

const consumer = process.argv[2]
const source = fileURLToPath(new URL('../test/fixtures/production/', import.meta.url))
const app = join(consumer, 'standalone')
const deployment = mkdtempSync(join(tmpdir(), 'nuxt-discord-deployment-'))
const env = { ...process.env, NUXT_TELEMETRY_DISABLED: '1' }
delete env.NITRO_PRESET
delete env.SERVER_PRESET
delete env.DISCORD_TOKEN
delete env.DISCORD_CLIENT_ID
delete env.DISCORD_CLIENT_SECRET
delete env.FIXTURE_CUSTOM_ACCESS
delete env.FIXTURE_PRIVATE_LINK
delete env.FIXTURE_RUNTIME_REPLY
delete env.FIXTURE_DISCORD_API
delete env.FIXTURE_HOSTED_DASHBOARD
delete env.DISCORD_DASHBOARD_PASSWORD_SHA256
delete env.DISCORD_DASHBOARD_ORIGIN
delete env.NUXT_DISCORD_GATEWAY_TIMEOUT
delete env.NUXT_DISCORD_SYNC
delete env.NUXT_DISCORD_AUTO_START

try {
  cpSync(source, app, { recursive: true })
  writeFileSync(join(app, 'app.vue'), '<template><NuxtPage /></template>')
  buildServer(deployment, env)
  assert.equal(existsSync(join(deployment, 'public/__discord-health')), false)
  assert.deepEqual(JSON.parse(readFileSync(join(deployment, 'public/build-check'), 'utf8')), {
    prerender: true,
    discordInitialized: false,
  })
  await checkServer('ready')
  // Take the original volume offline. Only the restored working directory has data.
  const snapshot = join(deployment, 'snapshot')
  renameSync(join(deployment, 'persistent-data'), snapshot)
  cpSync(snapshot, join(deployment, 'restore/persistent-data'), { recursive: true })
  await checkServer('restored')
  console.log('Restored application data and Discord registration history in a fresh worker.')
  await checkServer('reference-only')
  await checkServer('missing')
  await checkServer('rejected')
  await testGatewayResume(deployment, env)

  writeFileSync(join(app, 'app.vue'), '<template><div data-private-shell><NuxtPage /></div></template>')
  const hosted = join(deployment, 'hosted')
  buildServer(hosted, { ...env, FIXTURE_HOSTED_DASHBOARD: '1' })
  for (const path of ['discord', 'api/discord'])
    assert.equal(existsSync(join(hosted, 'public', path)), false, `prerendered private route: ${path}`)
  await checkServer('ready', hosted)
  const privateDashboard = join(deployment, 'private')
  buildServer(privateDashboard, { ...env, FIXTURE_HOSTED_DASHBOARD: '1', FIXTURE_PRIVATE_LINK: '1' })
  await checkServer('ready', privateDashboard, true)
  console.log('Standalone production server passed credentials, gateway, private dashboard and graceful shutdown checks.')
}
finally {
  rmSync(deployment, { recursive: true, force: true })
}

function buildServer(target, buildEnv) {
  const build = spawnSync(process.execPath, [join(consumer, 'node_modules/nuxt/bin/nuxt.mjs'), 'build'], {
    cwd: app,
    env: buildEnv,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  })
  const output = build.stdout + build.stderr
  assert.equal(build.status, 0, output)
  assert.doesNotMatch(output, /Failed to initialize Discord client|DISCORD_TOKEN environment variable is not set/, 'prerender must not start a Discord client')
  cpSync(join(app, '.output'), target, { recursive: true, verbatimSymlinks: true })
  const manifest = JSON.parse(readFileSync(join(target, 'nitro.json'), 'utf8'))
  assert.equal(manifest.preset, 'node-server')
  const assets = join(target, 'public/_nuxt')
  const dashboardRouter = readdirSync(assets).filter(file => file.endsWith('.js')).some(file =>
    readFileSync(join(assets, file), 'utf8').includes('discord-slash-commands'))
  assert.equal(dashboardRouter, buildEnv.FIXTURE_HOSTED_DASHBOARD === '1', 'compiled Vue router contains dashboard pages only in opted-in builds')
}

async function checkServer(mode, hosted, privateDashboard = false) {
  const runtimeEnv = { ...env, NODE_ENV: 'production', NITRO_PORT: '0', NITRO_HOST: '127.0.0.1', TEST_GATEWAY: mode, FIXTURE_RUNTIME_REPLY: 'pong' }
  if (hosted) {
    const port = createServer().listen(0, '127.0.0.1')
    await once(port, 'listening')
    runtimeEnv.NITRO_PORT = String(port.address().port)
    await new Promise(resolve => port.close(resolve))
    runtimeEnv.DISCORD_DASHBOARD_ORIGIN = `http://127.0.0.1:${runtimeEnv.NITRO_PORT}`
    runtimeEnv.DISCORD_DASHBOARD_PASSWORD_SHA256 = createHash('sha256').update('fixture-only').digest('hex')
    if (privateDashboard)
      runtimeEnv.FIXTURE_CUSTOM_ACCESS = '1'
    else
      runtimeEnv.DISCORD_CLIENT_SECRET = 'fixture-confidential-client'
  }
  if (mode === 'reference-only')
    runtimeEnv.NUXT_DISCORD_AUTO_START = 'false'
  else if (mode !== 'missing')
    Object.assign(runtimeEnv, { DISCORD_TOKEN: 'fixture-only', DISCORD_CLIENT_ID: '100000000000000001' })
  if (mode === 'restored')
    runtimeEnv.NUXT_DISCORD_SYNC = 'false'
  const entry = join(hosted ?? deployment, 'server/index.mjs')
  const child = spawn(process.execPath, ['--import', join(source, 'transport.mjs'), entry], {
    cwd: mode === 'restored' ? join(deployment, 'restore') : hosted ?? deployment,
    env: runtimeEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (data) => { log += data })
  const closed = once(child, 'close')
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000)
  try {
    if (mode === 'ready' || mode === 'restored' || mode === 'reference-only') {
      const readyMarkers = ['Listening on ']
      if (mode === 'ready')
        readyMarkers.push('fixture reply pong')
      if (mode === 'restored')
        readyMarkers.push('fixture restored')
      while (!readyMarkers.every(marker => log.includes(marker))) {
        if (child.exitCode !== null || child.signalCode)
          assert.fail(log)
        await delay(50)
      }
      const url = log.match(/Listening on (http:\/\/\S+)/)?.[1]
      assert.ok(url, log)
      if (mode === 'restored') {
        assert.match(log, /fixture restored pong/)
        assert.match(log, /fixture read \/applications\/100000000000000001\/commands/)
        assert.doesNotMatch(log, /fixture reply|fixture write/)
      }
      if (!privateDashboard)
        await checkProbes(url, mode !== 'reference-only')
      if (privateDashboard) {
        await checkPrivateDashboard(url)
      }
      else if (hosted) {
        await checkDashboard(url)
      }
      else {
        const custom = await fetch(new URL('/commands', url))
        assert.equal(custom.status, 200)
        const customPage = await custom.text()
        assert.match(customPage, /<h1\b[^>]*>Available commands<\/h1>/)
        assert.match(customPage, /id="command-ping"/)
        assert.match(customPage, /About ping/)
        const built = await fetch(new URL('/build-check', url))
        assert.equal(built.status, 200)
        assert.deepEqual(await built.json(), { prerender: true, discordInitialized: false })
        const catalog = await fetch(new URL('/api/discord/catalog', url))
        assert.ok(catalog.status === 404 || !catalog.headers.get('content-type')?.includes('json'))
        const details = await fetch(new URL('/api/discord/health', url))
        assert.equal(details.status, 404)
      }
      child.kill('SIGTERM')
      assert.deepEqual(await closed, [0, null], log)
      if (hosted && !privateDashboard)
        checkAudit(log)
      if (mode !== 'reference-only')
        assert.match(log, /fixture gateway closed/)
      else
        assert.doesNotMatch(log, /Failed to initialize Discord client|fixture reply pong/)
    }
    else {
      const [code, signal] = await closed
      assert.equal(signal, null, `Server did not exit on ${mode} credentials: ${log}`)
      assert.ok(code && code > 0, log)
      assert.match(log, mode === 'missing' ? /DISCORD_TOKEN/ : /TokenInvalid/)
      assert.doesNotMatch(log, /fixture-private-login-error/)
    }
  }
  finally {
    clearTimeout(timeout)
    if (child.exitCode === null && !child.signalCode)
      child.kill('SIGKILL')
    await closed
  }
}

async function checkPrivateDashboard(url) {
  for (const path of ['/__discord-health/live', '/__discord-health/ready'])
    assert.equal((await fetch(new URL(path, url))).status, 401, 'probes are disabled by default')
  const page = await fetch(new URL('/commands?locale=ja', url))
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /\/ピン/)
  assert.doesNotMatch(html, /Admin sign-in|localhost:3435|ref-admin-entry"/)
  const session = new URL('/__discord-auth/session', url)
  assert.equal((await fetch(session)).status, 401)
  const cookie = await signInDashboard(url, 'outsider')
  const response = await fetch(session, { headers: { cookie } })
  assert.deepEqual(await response.json(), { access: 'read' })
  const denied = await fetch(new URL('/api/discord/slash-command/register', url), {
    method: 'POST',
    headers: { cookie, origin: new URL(url).origin },
  })
  assert.equal(denied.status, 403)
}

function checkAudit(log) {
  const records = [...log.matchAll(/^fixture audit (.+)$/gm)].map(match => JSON.parse(match[1]))
  const entries = [...log.matchAll(/Dashboard audit (\{.+\})/g)].map(match => JSON.parse(match[1]))
  assert.deepEqual(entries, records)
  assert.doesNotMatch(log, /fixture-confidential-client|private-setting-value|private-command-text/)
  const owner = '100000000000000002'
  const reader = '100000000000000003'
  for (const record of records)
    assert.ok(Number.isFinite(Date.parse(record.timestamp)))
  assert.deepEqual(records.map(({ timestamp, ...fields }) => fields), [
    { userId: owner, action: 'test', status: 'ok', command: 'ping' },
    { userId: owner, action: 'test', status: 'error' },
    { userId: owner, action: 'sync', status: 'ok' },
    { userId: owner, action: 'settings', status: 'ok' },
    { userId: owner, action: 'settings', status: 'error' },
    { userId: reader, action: 'test', status: 'denied' },
    { userId: reader, action: 'sync', status: 'denied' },
    { userId: reader, action: 'autocomplete', status: 'denied' },
  ])
}

async function checkDashboard(url) {
  const get = (path, headers = {}) => fetch(new URL(path, url), { headers })
  const post = (path, cookie, origin = new URL(url).origin, body = { name: 'ping' }) => fetch(new URL(path, url), {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/json', cookie, origin },
    body: JSON.stringify(body),
  })
  const reference = await get('/api/discord/reference')
  assert.equal(reference.status, 200)
  const metadata = await reference.json()
  assert.deepEqual(metadata.commands.map(command => command.name), ['ping'])
  assert.deepEqual(Object.keys(metadata.commands[0]).sort(), ['description', 'name', 'options'])
  assert.deepEqual(metadata.availableLocales, ['ja'])
  const localized = await (await get('/api/discord/reference?locale=ja')).json()
  for (const path of ['/commands?locale=ja', '/api/discord/reference?locale=ja']) {
    const head = await fetch(new URL(path, url), { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
  }
  assert.equal(localized.commands[0].name, 'ping')
  assert.equal(localized.commands[0].displayName, 'ピン')
  assert.equal(localized.commands[0].options[0].displayName, '形式')
  assert.equal((await get('/api/discord/reference?locale=not-a-locale')).status, 400)
  const translatedPage = await (await get('/commands?locale=ja')).text()
  assert.match(translatedPage, /id="command-ping"/)
  assert.match(translatedPage, /\/ピン/)
  assert.match(translatedPage, /返信の形式を選びます/)
  const translatedDashboard = translatedPage.match(/<a [^>]*href="([^"]+)"[^>]*>Admin sign-in<\/a>/)?.[1]
  assert.equal(translatedDashboard, '/discord/slash-commands?locale=ja')
  const page = await get('/commands')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /id="command-ping"/)
  assert.match(html, /<details\b[\s\S]*?<summary\b[\s\S]*?<\/summary>[\s\S]*?Choose a reply style\.[\s\S]*?Detailed[\s\S]*?<\/details>/)
  assert.doesNotMatch(html, /data-private-shell|About ping|<script|__NUXT_DATA__|Sync to Discord|aria-label="Test \/ping"|\/api\/discord\/activity|discord\/commands\/ping\.ts/)
  const commandsPath = html.match(/<a [^>]*href="([^"]+)"[^>]*>Admin sign-in<\/a>/)?.[1]
  assert.equal(commandsPath, '/discord/slash-commands')
  const guest = await get(commandsPath, { accept: 'text/html' })
  assert.equal(guest.status, 401)
  const loginPath = (await guest.text()).match(/<a [^>]*href="([^"]+)"[^>]*>Sign in with Discord<\/a>/)?.[1]
  assert.equal(loginPath, '/__discord-auth/login?view=commands')
  assert.equal((await get('/__discord-auth/session')).status, 401)
  for (const path of ['/api/discord/health', '/__discord-health/ready/', '/__discord-health/live/stats'])
    assert.equal((await get(path)).status, 401, path)
  assert.equal((await post('/__discord-health/live', '')).status, 401)
  const obsolete = `Basic ${Buffer.from('admin:fixture-only').toString('base64')}`
  assert.equal((await get('/api/discord/activity', { authorization: obsolete })).status, 401)

  const translatedGuest = await get(translatedDashboard, { accept: 'text/html' })
  assert.equal(translatedGuest.status, 401)
  const translatedLogin = (await translatedGuest.text()).match(/<a [^>]*href="([^"]+)"[^>]*>Sign in with Discord<\/a>/)?.[1]?.replaceAll('&amp;', '&')
  assert.equal(translatedLogin, '/__discord-auth/login?view=commands&locale=ja')
  const owner = await signInDashboard(url, 'owner', translatedLogin, translatedDashboard)
  assert.deepEqual(await (await get('/__discord-auth/session', { cookie: owner })).json(), { access: 'manage' })
  assert.equal((await get(commandsPath, { cookie: owner })).status, 200)
  assert.deepEqual(await (await get('/api/discord/reference', { cookie: owner })).json(), metadata)
  const catalog = await (await get('/api/discord/catalog', { cookie: owner })).json()
  assert.equal(catalog.commands[0].path, 'discord/commands/ping.ts')
  const activity = await (await get('/api/discord/activity', { cookie: owner })).json()
  assert.ok(activity.some(entry => entry.name === '/ping' && entry.userId === 'fixture' && entry.status === 'ok'), 'dashboard sees the bot gateway dispatch')
  const run = '/api/discord/slash-command/test'
  assert.equal((await post(run, owner, 'https://other.example')).status, 403)
  assert.equal((await (await post(run, owner)).json()).response, 'pong')
  const unknown = await post(run, owner, undefined, { name: 'private-command-text', userId: 'spoofed' })
  assert.equal((await unknown.json()).ok, false)
  assert.equal((await post('/api/discord/slash-command/register', owner)).status, 200)
  const saved = await post('/api/settings', owner, undefined, { label: 'private-setting-value' })
  assert.deepEqual(await saved.json(), { saved: true })
  assert.equal((await post('/api/settings', owner)).status, 400)

  const reader = await signInDashboard(url, 'reader')
  const details = await get('/api/discord/health', { cookie: reader })
  assert.equal(details.status, 200)
  assert.match(details.headers.get('cache-control'), /no-store/)
  const health = await details.json()
  assert.equal(health.ready, true)
  assert.equal(health.gateway.reconnects, 0)
  assert.ok(health.gateway.lastReadyAt > 0)
  const { lastSuccessAt, ...counters } = health.interactions
  assert.ok(lastSuccessAt > 0)
  assert.deepEqual(counters, { active: 0, succeeded: 1, failed: 0, denied: 0, timedOut: 0, lastFailureAt: null }, 'dashboard simulations should not affect production counters')
  assert.doesNotMatch(JSON.stringify(health), /fixture|ping|private-command-text/)
  assert.deepEqual(await (await get('/__discord-auth/session', { cookie: reader })).json(), { access: 'read' })
  assert.equal((await get('/api/discord/activity', { cookie: reader })).status, 200)
  assert.equal((await post(run, reader)).status, 403)
  assert.equal((await post('/api/discord/slash-command/register', reader)).status, 403)
  assert.equal((await post('/api/discord/slash-command/autocomplete', reader)).status, 403)
  assert.equal((await post('/api/settings', reader)).status, 403)

  const outsider = await signInDashboard(url, 'outsider', loginPath, commandsPath)
  assert.equal((await get('/api/discord/health', { cookie: outsider })).status, 403)
  const denied = await get(commandsPath, { cookie: outsider, accept: 'text/html' })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /<form method="post" action="\/__discord-auth\/logout">/)
  assert.equal((await get('/__discord-auth/session', { cookie: outsider })).status, 403)
  const logout = await post('/__discord-auth/logout', owner)
  assert.equal(logout.status, 303)
  assert.equal((await get('/__discord-auth/session', { cookie: owner })).status, 401)
}
