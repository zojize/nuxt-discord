import type { DiscordCommandReference } from '../../types'
import { useFetch, useRequestHeaders } from '#imports'

export function useDiscordCommandReference() {
  return useFetch<DiscordCommandReference>('/api/discord/reference', {
    headers: import.meta.server ? useRequestHeaders(['host', 'cookie']) : undefined,
  })
}
