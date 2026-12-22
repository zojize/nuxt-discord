import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { afterEach, expect, it } from 'vitest'
import probes from '../src/runtime/health'

const client = Symbol.for('discord-client')
afterEach(() => {
  Reflect.deleteProperty(globalThis, client)
})

const handle = toWebHandler(createApp()
  .use(probes)
  .use(defineEventHandler(() => 'dashboard auth')))

function get(path: string, method = 'GET') {
  return handle(new Request(`http://localhost/__discord-health/${path}`, { method }))
}

it('separates process liveness from gateway readiness and returns only uncached booleans', async () => {
  const live = await get('live')
  expect(live.status).toBe(200)
  expect(live.headers.get('cache-control')).toContain('no-store')
  expect(await live.json()).toEqual({ ok: true })
  const stopped = await get('ready')
  expect(stopped.status).toBe(503)
  expect(await stopped.json()).toEqual({ ok: false })
  let connected = false
  Reflect.set(globalThis, client, { isReady: () => connected, token: 'private' })
  expect((await get('ready')).status).toBe(503)
  connected = true
  const ready = await get('ready?verbose=true')
  expect(ready.status).toBe(200)
  expect(ready.headers.get('cache-control')).toContain('no-store')
  expect(await ready.json()).toEqual({ ok: true })
  connected = false
  expect((await get('ready', 'HEAD')).status).toBe(503)
  expect((await get('live', 'HEAD')).status).toBe(200)
  for (const path of ['ready/', 'live/stats', '', '%72eady'])
    expect(await (await get(path)).text()).toBe('dashboard auth')
  expect(await (await get('ready', 'POST')).text()).toBe('dashboard auth')
})
