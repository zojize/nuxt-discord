<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from '#imports'
import { appearanceSelect } from './appearance-select'
import DashboardHeader from './DashboardHeader'

const route = useRoute()
const hosted = !import.meta.dev

const nav = computed(() => [
  { label: 'Overview', href: '/discord' },
  { label: 'Commands', href: '/discord/slash-commands' },
  { label: 'Context Menus', href: '/discord/context-menus' },
  { label: 'Listeners', href: '/discord/listeners' },
  { label: 'Activity', href: '/discord/activity' },
].map(item => ({ ...item, active: route.path === item.href })))
</script>

<template>
  <DashboardHeader home="/discord" :items="nav" :hosted="hosted">
    <template #link="{ attrs, label }">
      <NuxtLink :to="attrs.href" :aria-current="attrs['aria-current']">
        {{ label }}
      </NuxtLink>
    </template>
    <UColorModeSelect v-bind="appearanceSelect" />
    <a
      href="https://github.com/zojize/nuxt-discord"
      target="_blank"
      title="View on GitHub"
      class="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-highlighted"
    >
      <UIcon name="i-simple-icons-github" class="size-4" />
    </a>
    <form v-if="hosted" method="post" action="/__discord-auth/logout">
      <button type="submit" class="min-h-11 cursor-pointer rounded-md px-2 text-sm font-medium text-muted hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-primary">
        Sign out
      </button>
    </form>
  </DashboardHeader>
</template>

<style src="../reference.css"></style>
