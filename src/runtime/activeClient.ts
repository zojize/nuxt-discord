import type { DiscordClient } from './server/utils/client'

// Command reloads can load a second copy of the module in the same worker.
const key = Symbol.for('discord-client')

export function activeClient(): DiscordClient | undefined {
  return Reflect.get(globalThis, key)
}

export function installClient(client: DiscordClient) {
  Reflect.set(globalThis, key, client)
  return () => {
    if (activeClient() === client)
      Reflect.deleteProperty(globalThis, key)
  }
}
