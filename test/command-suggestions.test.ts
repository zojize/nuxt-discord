import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { useCommandSuggestions } from '../src/runtime/client/useCommandSuggestions'

afterEach(() => vi.useRealTimers())

it('only shows suggestions for the current option and query, even if older responses arrive last', async () => {
  vi.useFakeTimers()
  const first = Promise.withResolvers<{ name: string, value: number }[]>()
  const second = Promise.withResolvers<{ name: string, value: number }[]>()
  const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const request = shallowRef({ command: 'pull', option: 'pool', value: '', options: {} })
  const scope = effectScope()
  const state = scope.run(() => useCommandSuggestions(request, load))!

  await vi.advanceTimersByTimeAsync(150)
  request.value = { ...request.value, value: 'standard' }
  await nextTick()
  expect(load.mock.calls[0]![1].aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(150)
  const choice = { name: 'Standard', value: 13 }
  second.resolve([choice])
  await second.promise
  first.resolve([{ name: 'Old pool', value: 42 }])
  await first.promise
  expect(state.suggestions.value).toEqual([choice])
  expect(state.status.value).toBe('ready')
  scope.stop()
})

it('cancels a dismissed lookup and distinguishes a failed lookup from an empty response', async () => {
  vi.useFakeTimers()
  const body = { command: 'greet', option: 'name', value: 'x', options: {} }
  const request = shallowRef<typeof body>()
  const load = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce([])
  const scope = effectScope()
  const state = scope.run(() => useCommandSuggestions(request, load))!

  request.value = body
  await nextTick()
  request.value = undefined
  await nextTick()
  await vi.advanceTimersByTimeAsync(150)
  expect(load).not.toHaveBeenCalled()
  expect(state.status.value).toBe('idle')

  request.value = body
  await nextTick()
  await vi.advanceTimersByTimeAsync(150)
  expect(state.status.value).toBe('error')
  request.value = { ...body, value: 'xx' }
  await nextTick()
  await vi.advanceTimersByTimeAsync(150)
  expect(state.suggestions.value).toEqual([])
  expect(state.status.value).toBe('ready')
  scope.stop()
})
