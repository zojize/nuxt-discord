import type { Client } from 'discord.js'
import { Events } from 'discord.js'
import { DiscordConfigurationError, logDiscordFailure } from './diagnostics'

function clientError(error: Error) {
  logDiscordFailure('Discord client error:', error)
}

function shardError(error: Error, id: number) {
  logDiscordFailure(`Discord shard ${id} error:`, error)
}

// discord.js keeps the manager ready during individual shard reconnects.
export class GatewayHealth {
  #unavailable = new Set<number>()
  #timer?: ReturnType<typeof setTimeout>
  #timeout: number
  #fail: (message: string) => void
  #unavailableSince: number | null = null
  #lastReadyAt: number | null = null
  #reconnects = 0

  constructor(onFailure: (message: string) => void, timeout = 0) {
    if (!Number.isSafeInteger(timeout) || timeout < 0 || timeout > 2_147_483_647)
      throw new DiscordConfigurationError('discord.gatewayTimeout must be an integer from 0 to 2147483647 milliseconds.')
    this.#timeout = timeout
    this.#fail = onFailure
  }

  #watch(reconnecting = false) {
    if (this.#unavailableSince !== null)
      return
    this.#unavailableSince = Date.now()
    if (reconnecting)
      this.#reconnects++
    if (!this.#timeout)
      return
    this.#timer = setTimeout(() => {
      this.#fail(`Discord gateway unavailable for ${this.#timeout} ms.`)
    }, this.#timeout)
    this.#timer.unref()
  }

  #clear() {
    this.#unavailableSince = null
    clearTimeout(this.#timer)
    this.#timer = undefined
  }

  start(signal: AbortSignal) {
    this.#watch()
    signal.addEventListener('abort', () => {
      this.#clear()
      this.#unavailable.clear()
    }, { once: true })
  }

  observe(client: Client, signal: AbortSignal) {
    const disconnected = ({ code }: { code: number }, id: number) => {
      this.#fail(`Discord shard ${id} disconnected and cannot reconnect. Close code: ${code}`)
    }
    const reconnecting = (id: number) => {
      this.#unavailable.add(id)
      this.#watch(true)
    }
    const ready = () => {
      if (this.#unavailableSince !== null && this.isReady(client)) {
        this.#lastReadyAt = Date.now()
        this.#clear()
      }
    }
    const recovered = (id: number) => {
      this.#unavailable.delete(id)
      ready()
    }
    // Keep the error listener through destroy(). EventEmitter throws unhandled errors.
    client.on(Events.Error, clientError)
    client.on(Events.ShardError, shardError)
    client.on(Events.ClientReady, ready)
    client.on(Events.ShardDisconnect, disconnected)
    client.on(Events.ShardReconnecting, reconnecting)
    client.on(Events.ShardResume, recovered)
    client.on(Events.ShardReady, recovered)
    signal.addEventListener('abort', () => {
      client.off(Events.ClientReady, ready)
      client.off(Events.ShardError, shardError)
      client.off(Events.ShardDisconnect, disconnected)
      client.off(Events.ShardReconnecting, reconnecting)
      client.off(Events.ShardResume, recovered)
      client.off(Events.ShardReady, recovered)
    }, { once: true })
  }

  isReady(client: Client | null) {
    return this.#unavailable.size === 0 && !!client?.isReady()
  }

  snapshot() {
    return {
      lastReadyAt: this.#lastReadyAt,
      unavailableSince: this.#unavailableSince,
      unavailableShards: this.#unavailable.size,
      reconnects: this.#reconnects,
    }
  }
}
