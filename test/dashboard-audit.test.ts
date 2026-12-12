import type { H3Event } from 'h3'
import type { DashboardAuditEntry } from '../src/types'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { beforeEach, expect, it, vi } from 'vitest'
import { identifyManager } from '../src/runtime/dashboard/audit'
import { logger } from '../src/runtime/logger'
import register from '../src/runtime/server/api/discord/slash-command/register.post'
import { auditDiscordSettings } from '../src/runtime/server/utils/auditDiscordSettings'

const { observe, sync } = vi.hoisted(() => ({
  observe: vi.fn<(name: string, entry: DashboardAuditEntry) => Promise<void>>(),
  sync: vi.fn(),
}))
vi.mock('nitropack/runtime', () => ({ useNitroApp: () => ({ hooks: { callHook: observe } }) }))
vi.mock('../src/runtime/logger', () => ({ logger: { log: vi.fn(), error: vi.fn() } }))
vi.mock('../src/runtime/server/utils/useDiscordClient', () => ({
  useDiscordClient: () => ({ syncCommandRegistrations: sync }),
}))

beforeEach(() => vi.resetAllMocks())

const manager = '100000000000000002'
const callSync = toWebHandler(createApp().use(defineEventHandler((event) => {
  identifyManager(event, manager)
  return register(event)
})))

it.each([
  { results: [], status: 'ok' },
  { results: [{ error: 'sensitive detail' }], status: 'error' },
  { results: [{ scope: 'global' }, { error: 'sensitive detail' }], status: 'partial' },
])('records a single $status outcome for a sync even when the observer fails', async ({ results, status }) => {
  sync.mockResolvedValue(results)
  observe.mockRejectedValueOnce(new Error('private observer error'))
  const response = await callSync(new Request('https://bot.example/sync', { method: 'POST' }))
  expect(await response.json()).toEqual(results)
  expect(sync).toHaveBeenCalledOnce()
  expect(observe).toHaveBeenCalledExactlyOnceWith('discord:dashboard:audit', {
    action: 'sync',
    status,
    userId: manager,
    timestamp: expect.any(String),
  })
  const entry = observe.mock.calls[0]![1]
  expect(Object.isFrozen(entry)).toBe(true)
  expect(logger.log).toHaveBeenCalledExactlyOnceWith('Dashboard audit', JSON.stringify(entry))
  expect(logger.error).toHaveBeenCalledExactlyOnceWith('Dashboard audit hook failed.')
})

it('records concurrent settings saves against the verified request and preserves the original error', async () => {
  const event = { method: 'POST' } as H3Event
  const other = { method: 'PATCH' } as H3Event
  identifyManager(event, manager)
  identifyManager(other, '100000000000000003')
  const failure = new Error('private setting value')
  const save = Promise.withResolvers<string>()
  const pending = auditDiscordSettings(event, () => save.promise)
  await expect(auditDiscordSettings(other, async () => {
    throw failure
  })).rejects.toBe(failure)
  save.resolve('private result')
  expect(await pending).toBe('private result')
  expect(observe.mock.calls.map(([, entry]) => entry)).toEqual([
    { userId: '100000000000000003', status: 'error', action: 'settings', timestamp: expect.any(String) },
    { userId: manager, status: 'ok', action: 'settings', timestamp: expect.any(String) },
  ])
})

it('requires a manager on the same write request before running a settings handler', async () => {
  const save = vi.fn()
  const event = { method: 'GET', context: {} } as H3Event
  identifyManager(event, manager)
  expect(() => auditDiscordSettings(event, save)).toThrow(/write request/)
  const nested = { method: 'POST', context: event.context } as H3Event
  await expect(auditDiscordSettings(nested, save)).rejects.toMatchObject({ statusCode: 403 })
  expect(save).not.toHaveBeenCalled()
  expect(observe).not.toHaveBeenCalled()
})
