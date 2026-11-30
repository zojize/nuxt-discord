import type { Ref } from 'vue'
import type { DiscordLocale } from '../localization'
import type { TesterChoice } from './testerCommands'
import { shallowRef, watch } from 'vue'

interface SuggestionRequest {
  locale?: DiscordLocale
  commandGuildId?: string | null
  command: string
  option: string
  value: string
  options: Record<string, string>
}

export function useCommandSuggestions(
  request: Readonly<Ref<SuggestionRequest | undefined>>,
  load: (request: SuggestionRequest, signal: AbortSignal) => TesterChoice[] | Promise<TesterChoice[]>,
) {
  const suggestions = shallowRef<TesterChoice[]>([])
  const status = shallowRef<'idle' | 'loading' | 'ready' | 'error'>('idle')

  watch(request, (body, _, onCleanup) => {
    suggestions.value = []
    status.value = body ? 'loading' : 'idle'
    if (!body)
      return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await load(body, controller.signal)
        if (!controller.signal.aborted) {
          suggestions.value = result
          status.value = 'ready'
        }
      }
      catch {
        if (!controller.signal.aborted)
          status.value = 'error'
      }
    }, 150)
    onCleanup(() => {
      clearTimeout(timer)
      controller.abort()
    })
  }, { immediate: true })
  return { suggestions, status }
}
