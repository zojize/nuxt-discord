import type { DiscordClient } from './client'
import { createError } from 'h3'
import { activeClient } from '../../activeClient'

/**
 * Retrieves this worker's Discord client.
 */
export function useDiscordClient(): DiscordClient {
  const client = activeClient()

  if (!client) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Discord client not initialized',
    })
  }

  return client
}
