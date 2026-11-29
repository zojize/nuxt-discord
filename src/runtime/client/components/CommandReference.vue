<script setup lang="ts">
import type { DiscordCommandReference } from '../../../types'
import ReferenceContent from './ReferenceContent'

defineProps<{ catalog: DiscordCommandReference, title?: string }>()
defineSlots<{
  'default'?: () => unknown
  'command-footer'?: (props: { command: DiscordCommandReference['commands'][number] }) => unknown
}>()
</script>

<template>
  <ReferenceContent :catalog="catalog" :title="title">
    <slot />
    <template v-if="$slots['command-footer']" #command-footer="{ command }">
      <slot name="command-footer" :command="command" />
    </template>
  </ReferenceContent>
</template>

<style src="../reference.css"></style>
