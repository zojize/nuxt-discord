import type { MaybeRefOrGetter } from 'vue'
import type { DiscordCommandReference } from '../../types'
import type { DiscordLocale } from '../localization'
import { computed, toValue } from 'vue'
import { useFetch, useRequestHeaders } from '#imports'

export function useDiscordCommandReference(options: { locale?: MaybeRefOrGetter<DiscordLocale | undefined> } = {}) {
  const url = computed(() => {
    const locale = toValue(options.locale)
    return locale ? `/api/discord/reference?locale=${encodeURIComponent(locale)}` : '/api/discord/reference'
  })
  return useFetch<DiscordCommandReference>(url, {
    headers: import.meta.server ? useRequestHeaders(['host', 'cookie']) : undefined,
  })
}
