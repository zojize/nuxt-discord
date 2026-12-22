import { EventEmitter } from 'node:events'
import { Events } from 'discord.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DiscordClient } from '../src/runtime/server/utils/client'

const mocks = vi.hoisted(() => ({
  login: vi.fn<() => Promise<string>>(),
  destroy: vi.fn<() => Promise<void>>(),
  hook: vi.fn(),
  clients: [] as EventEmitter[],
}))
vi.mock('discord.js', async (original) => {
  const sdk = await original<typeof import('discord.js')>()
  return {
    ...sdk,
    Client: class extends EventEmitter {
      login = mocks.login
      destroy = mocks.destroy
      // discord.js keeps the manager ready while an individual shard reconnects.
      ready = false
      isReady = () => this.ready
      constructor() {
        super()
        this.once(sdk.Events.ClientReady, () => {
          this.ready = true
        })
        mocks.clients.push(this)
      }
    },
  }
})
vi.mock('nitropack/runtime', () => ({
  useRuntimeConfig: () => ({ discord: {} }),
  useNitroApp: () => ({ hooks: { hook: vi.fn(), callHook: mocks.hook } }),
}))
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('DISCORD_CLIENT_ID', '100000000000000001')
  vi.stubEnv('DISCORD_TOKEN', 'offline')
  mocks.clients.length = 0
  mocks.login.mockResolvedValue('offline')
  mocks.destroy.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('stays unready until every interrupted shard resumes or identifies again', async () => {
  const bot = new DiscordClient()
  const started = bot.start({ intents: [] })
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledOnce())
  const gateway = mocks.clients[0]!
  expect(bot.isReady()).toBe(false)
  gateway.emit(Events.ClientReady, gateway)
  await started
  expect(bot.isReady()).toBe(true)
  const first = bot.getHealth()
  expect(first.gateway).toMatchObject({ lastReadyAt: expect.any(Number), unavailableSince: null, reconnects: 0 })
  gateway.emit(Events.ShardReconnecting, 0)
  gateway.emit(Events.ShardReconnecting, 1)
  gateway.emit(Events.ShardReconnecting, 0)
  expect(bot.isReady()).toBe(false)
  gateway.emit(Events.ShardResume, 0, 2)
  expect(bot.isReady()).toBe(false)
  expect(bot.getHealth()).toMatchObject({
    ready: false,
    gateway: { reconnects: 1, unavailableSince: expect.any(Number), unavailableShards: 1 },
  })
  gateway.emit(Events.ShardReady, 1)
  expect(bot.isReady()).toBe(true)
  expect(bot.getHealth().gateway).toMatchObject({ reconnects: 1, unavailableSince: null, unavailableShards: 0 })
  expect(first.gateway.reconnects).toBe(0)
  await bot.stop()
  gateway.emit(Events.ShardReady, 0)
  expect(bot.isReady()).toBe(false)
})

it('keeps one gateway client when start is called during a reconnect', async () => {
  const bot = new DiscordClient()
  const started = bot.start({ intents: [] })
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledOnce())
  mocks.clients[0]!.emit(Events.ClientReady, mocks.clients[0])
  await started
  void bot.start({ intents: [] })
  await Promise.resolve()
  expect(mocks.login).toHaveBeenCalledOnce()
  await bot.stop()
})

it('logs safe SDK diagnostics without crashing the worker or marking a live connection down', async () => {
  const bot = new DiscordClient()
  const started = bot.start({ intents: [] })
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledOnce())
  const gateway = mocks.clients[0]!
  gateway.emit(Events.ClientReady, gateway)
  await started
  const output = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const error = Object.assign(new Error('private upstream URL'), { code: 'ECONNRESET' })
    gateway.emit(Events.Error, error)
    gateway.emit(Events.ShardError, error, 0)
    expect(output).toHaveBeenCalledTimes(2)
    const logs = JSON.stringify(output.mock.calls)
    expect(logs).toContain('ECONNRESET')
    expect(logs).not.toContain('private')
    expect(bot.isReady()).toBe(true)
  }
  finally {
    output.mockRestore()
    await bot.stop()
  }
})

it('gives one continuous outage a single deadline and cancels it on recovery or shutdown', async () => {
  vi.useFakeTimers()
  const onFailure = vi.fn()
  const bot = new DiscordClient({ timeout: 10_000, onFailure })
  const started = bot.start({ intents: [] })
  await vi.advanceTimersByTimeAsync(0)
  const gateway = mocks.clients[0]!
  gateway.emit(Events.ClientReady, gateway)
  await started
  gateway.emit(Events.ShardReconnecting, 1)
  await vi.advanceTimersByTimeAsync(9900)
  gateway.emit(Events.ShardResume, 1, 0)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(onFailure).not.toHaveBeenCalled()
  gateway.emit(Events.ShardReconnecting, 1)
  await vi.advanceTimersByTimeAsync(8000)
  gateway.emit(Events.ShardReconnecting, 1)
  gateway.emit(Events.ShardReconnecting, 2)
  gateway.emit(Events.ShardReady, 1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(onFailure).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/10000/))
  expect(mocks.login).toHaveBeenCalledOnce()
  await bot.stop()
  gateway.emit(Events.ShardReconnecting, 2)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(onFailure).toHaveBeenCalledOnce()
})

it('cancels startup during configuration and allows a later login', async () => {
  const bot = new DiscordClient()
  const config = Promise.withResolvers<void>()
  mocks.hook.mockReturnValueOnce(config.promise)
  const started = bot.start({ intents: [] })
  const result = started.catch((error: Error) => error)
  await bot.stop()
  config.resolve()
  await Promise.resolve()
  expect(mocks.login).not.toHaveBeenCalled()
  expect(await result).toBeInstanceOf(Error)
  const restarted = bot.start({ intents: [] })
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledOnce())
  mocks.clients[0]!.emit(Events.ClientReady, mocks.clients[0])
  await restarted
  await bot.stop()
})

it('ignores late interactions and file listeners from a replaced gateway', async () => {
  vi.useFakeTimers()
  const bot = new DiscordClient()
  const listener = vi.fn()
  const reply = vi.fn().mockResolvedValue({})
  bot.registerListeners([{ event: Events.InteractionCreate, execute: listener }])
  bot.addSlashCommand({ name: 'ping', path: 'ping.ts', description: 'Ping', parents: [], options: [], execute: () => 'pong' })
  for (let index = 0; index < 2; index++) {
    const started = bot.start({ intents: [] })
    await vi.advanceTimersByTimeAsync(0)
    mocks.clients[index]!.emit(Events.ClientReady, mocks.clients[index])
    await started
    if (index === 0)
      await bot.stop()
  }
  for (const gateway of mocks.clients) {
    gateway.emit(Events.InteractionCreate, {
      commandName: 'ping',
      isMessageContextMenuCommand: () => false,
      isUserContextMenuCommand: () => false,
      isChatInputCommand: () => true,
      isAutocomplete: () => false,
      options: {},
      reply,
    })
  }
  await vi.advanceTimersByTimeAsync(0)
  expect(reply).toHaveBeenCalledOnce()
  expect(listener).toHaveBeenCalledOnce()
  expect(bot.getHealth().interactions.succeeded).toBe(1)
  await bot.stop()
})

it('reports an unrecoverable close before the first ready event without leaking the reason', async () => {
  vi.useFakeTimers()
  const onFailure = vi.fn()
  const bot = new DiscordClient({ timeout: 10_000, onFailure })
  const started = bot.start({ intents: [] }).catch((error: Error) => error)
  await vi.advanceTimersByTimeAsync(0)
  const gateway = mocks.clients[0]!
  gateway.emit(Events.ShardDisconnect, { code: 4014, reason: 'private' }, 2)
  expect(onFailure).toHaveBeenCalledExactlyOnceWith('Discord shard 2 disconnected and cannot reconnect. Close code: 4014')
  expect(await started).toBeInstanceOf(Error)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(onFailure).toHaveBeenCalledOnce()
  expect(bot.isReady()).toBe(false)
})

it('cancels a stalled initial login, can restart, and disarms its old deadline on stop', async () => {
  vi.useFakeTimers()
  const onFailure = vi.fn()
  const bot = new DiscordClient({ timeout: 2000, onFailure })
  mocks.login.mockReturnValueOnce(new Promise(() => {}))
  const stalled = bot.start({ intents: [] }).catch((error: Error) => error)
  await vi.advanceTimersByTimeAsync(2000)
  expect(onFailure).toHaveBeenCalledOnce()
  expect(await stalled).toBeInstanceOf(Error)
  const restarted = bot.start({ intents: [] })
  await vi.advanceTimersByTimeAsync(0)
  const gateway = mocks.clients[1]!
  gateway.emit(Events.ClientReady, gateway)
  await restarted
  mocks.clients[0]!.emit(Events.ShardDisconnect, { code: 4004 }, 0)
  expect(bot.isReady()).toBe(true)
  gateway.emit(Events.ShardReconnecting, 0)
  await bot.stop()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(onFailure).toHaveBeenCalledOnce()
})

it.each([-1, 0.5, Number.NaN, 2_147_483_648])('rejects an invalid gateway timeout of %s', (timeout) => {
  expect(() => new DiscordClient({ timeout })).toThrow(/gatewayTimeout/)
})

it('cancels a pending ready event and serializes restart with destruction', async () => {
  const bot = new DiscordClient()
  const started = bot.start({ intents: [] })
  const result = started.catch((error: Error) => error)
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledOnce())
  const teardown = Promise.withResolvers<void>()
  mocks.destroy.mockReturnValueOnce(teardown.promise)
  const stopped = bot.stop()
  const restarted = bot.start({ intents: [] })
  expect(mocks.login).toHaveBeenCalledOnce()
  teardown.resolve()
  await stopped
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledTimes(2))
  expect(await result).toBeInstanceOf(Error)
  mocks.clients[1]!.emit(Events.ClientReady, mocks.clients[1])
  await restarted
  await bot.stop()
})
