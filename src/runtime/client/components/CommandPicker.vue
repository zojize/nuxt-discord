<script setup lang="ts">
import type { LocalizationMap } from 'discord.js'
import { useTemplateRef, watch } from 'vue'
import ChatAvatar from './ChatAvatar.vue'

export interface PickerItem {
  defaultName?: string
  nameLocalizations?: LocalizationMap | null
  name: string
  value: string
  commandGuildId?: string | null
  scopeLabel?: string
  description?: string
  required?: string[]
  optional?: number
}
const props = defineProps<{ id: string, label: string, status: string, loading?: boolean, items: PickerItem[], index: number, commands?: boolean, searching?: boolean }>()
defineEmits<{ choose: [item: PickerItem], highlight: [index: number] }>()
const list = useTemplateRef('list')
watch(() => props.index, (index) => {
  const el = list.value
  const row = document.getElementById(`${props.id}-${index}`)
  if (!el || !row)
    return
  const panel = el.getBoundingClientRect()
  const item = row.getBoundingClientRect()
  if (item.top < panel.top)
    el.scrollTop += item.top - panel.top
  else if (item.bottom > panel.bottom)
    el.scrollTop += item.bottom - panel.bottom
}, { flush: 'post' })
</script>

<template>
  <div class="absolute inset-x-2 bottom-full z-20 mb-1.5 flex max-h-[min(30.625rem,55dvh,var(--picker-space,55dvh),calc(var(--composer-viewport,100dvh)-100%-1.5rem))] overflow-hidden rounded bg-chat-panel shadow-[0_4px_18px_#0005] ring-1 ring-black/20">
    <div v-if="commands && !searching" aria-hidden="true" class="flex w-[2.875rem] shrink-0 justify-center bg-chat-sidebar pt-3">
      <ChatAvatar class="size-8" />
    </div>
    <div :id="id" ref="list" role="listbox" :aria-label="label" :aria-busy="loading || undefined" class="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-none px-2 pb-2">
      <h3 v-if="commands || items.length || loading" class="flex h-[2.625rem] items-center text-[.8125rem] font-semibold text-chat-muted" :class="{ 'px-2': commands }">
        {{ label }}
      </h3>
      <div
        v-for="(item, i) in items" :id="`${id}-${i}`" :key="`${item.commandGuildId}:${item.value}`" role="option"
        :aria-selected="i === index" class="flex cursor-pointer items-center gap-4 rounded px-2 aria-selected:bg-chat-hover"
        :class="commands ? 'min-h-14' : 'min-h-9'"
        @pointermove="$event.pointerType === 'mouse' && $emit('highlight', i)" @pointerdown.prevent @click="$emit('choose', item)"
      >
        <ChatAvatar v-if="commands && searching" class="size-8" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-medium">{{ item.name }}</span>
            <span v-if="item.scopeLabel" class="text-xs text-chat-muted">{{ item.scopeLabel }}</span>
            <span v-for="arg in item.required" :key="arg" class="rounded-sm bg-chat-text/10 px-1 text-sm leading-[1.25]">{{ arg }}</span>
            <span v-if="item.optional" class="text-xs text-chat-muted">+{{ item.optional }} optional</span>
          </div>
          <p v-if="item.description" class="truncate text-xs leading-[1.5] text-chat-muted">
            {{ item.description }}
          </p>
        </div>
        <span v-if="commands && searching" class="hidden shrink-0 text-xs text-chat-muted sm:inline">nuxt-discord</span>
      </div>
      <p v-if="!items.length && status" role="status" class="px-2 pt-3 pb-1 text-sm text-chat-muted">
        {{ status }}
      </p>
    </div>
  </div>
</template>

<style scoped>
@media (forced-colors: active) {
  [role="option"][aria-selected="true"] { outline: 2px solid Highlight; outline-offset: -2px; }
}
</style>
