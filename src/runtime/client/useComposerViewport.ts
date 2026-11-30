import { useEventListener } from '@vueuse/core'
import { computed, onMounted, shallowRef } from 'vue'

export function useComposerViewport() {
  const viewport = import.meta.client ? window.visualViewport : null
  const inset = shallowRef(0)
  const height = shallowRef(0)

  function measure() {
    if (!viewport)
      return
    // Some mobile keyboards shrink only the visual viewport. Leave pinch zoom to the browser.
    inset.value = viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0
    height.value = viewport.scale === 1 ? viewport.height : 0
  }
  onMounted(measure)
  useEventListener(viewport, ['resize', 'scroll'], measure, { passive: true })
  return computed(() => ({
    '--keyboard-inset': `${inset.value}px`,
    '--composer-viewport': height.value ? `${height.value}px` : '100dvh',
  }))
}
