<script lang="ts" setup>
import type { SlashCommandOption } from '../../../types'
import type { DiscordLocale } from '../../localization'
import { useTemplateRef } from 'vue'
import { computed, ref, useFetch, useRoute } from '#imports'
import { discordLocaleName, discordLocales, isDiscordLocale } from '../../localization'
import CommandCard from '../components/CommandCard'
import CommandsHeading from '../components/CommandsHeading'
import CommandTestBar from '../components/CommandTestBar.vue'
import TheHeader from '../components/TheHeader.vue'
import { testerCommandRows } from '../testerCommands'

import { useCommandRegistry } from '../useCommandRegistry'

function getRemoteId(command: any): string | undefined {
  if ('remote' in command && command.remote?.id)
    return command.remote.id
}

const { commands, diff, status, refresh: refreshDiff } = useCommandRegistry()
const tester = useTemplateRef('tester')
const requestedLocale = useRoute().query.locale
const locale = ref<DiscordLocale>(isDiscordLocale(requestedLocale) ? requestedLocale : 'en-US')
const languages = discordLocales.map(value => ({ value, label: discordLocaleName(value) }))

const { data: session, status: sessionStatus } = useFetch<{ access: 'read' | 'manage' }>('/__discord-auth/session', {
  server: false,
  immediate: !import.meta.dev,
})
const canManage = computed(() => import.meta.dev || (sessionStatus.value === 'success' && session.value?.access === 'manage'))

const commandsWithStatus = computed(() => {
  if (!diff.value) {
    return commands.value.flatMap((cmd) => {
      const scopes = cmd.guilds === true ? [''] : cmd.guilds ?? ['global']
      return [...new Set(scopes)].map(scope => ({ ...cmd, status: 'unknown' as const, scope }))
    })
  }

  return [
    ...diff.value.conflict.map(cmd => ({ ...cmd, status: 'conflict' as const })),
    ...diff.value.added.map(cmd => ({ ...cmd, status: 'added' as const })),
    ...diff.value.removed.map(cmd => ({
      name: cmd.name,
      description: cmd.description,
      path: '',
      scope: cmd.scope,
      options: (cmd.options as SlashCommandOption[]) ?? [],
      status: 'removed' as const,
      remote: cmd,
    })),
    ...diff.value.changed.map(({ remote, local }) => ({ ...local, status: 'changed' as const, remote })),
    ...diff.value.synced.map(({ remote, local }) => ({ ...local, status: 'synced' as const, remote })),
  ]
})

const localDefinitions = computed(() => Map.groupBy(commands.value, cmd => cmd.name))

function testable(command: { name: string, scope: string, status: string }) {
  if (command.status !== 'unknown')
    return command.status !== 'removed' && command.status !== 'conflict'
  const definitions = localDefinitions.value.get(command.name) ?? []
  if (definitions.length < 2)
    return definitions.length === 1
  // Bare @guild registrations need the server's resolved scope before disambiguation.
  return !!command.scope && definitions.filter(({ guilds }) => guilds === true
    ? command.scope !== 'global'
    : (guilds ?? ['global']).includes(command.scope)).length === 1
}

function registrationGuildId(scope: string) {
  if (scope === 'global')
    return null
  return scope || undefined
}

const testerCommands = computed(() => commandsWithStatus.value
  .filter(cmd => !cmd.name.includes(' ') && testable(cmd))
  .map(cmd => ({ ...cmd, commandGuildId: registrationGuildId(cmd.scope) })))

const sortedCommands = computed(() => {
  const rows = testerCommandRows(testerCommands.value, locale.value)
  const byRegistration = new Map(rows.map(row => [`${row.commandGuildId}/${row.name}`, row]))
  return commandsWithStatus.value.map((cmd) => {
    const display = byRegistration.get(`${registrationGuildId(cmd.scope)}/${cmd.name}`)
    return { ...cmd, displayName: display?.displayName ?? cmd.name, displayDescription: display?.displayDescription, options: display?.options ?? cmd.options }
  }).toSorted((a, b) => a.displayName.localeCompare(b.displayName, locale.value))
})

const allSynced = computed(() => diff.value && !diff.value.menuChanges && commandsWithStatus.value.every(cmd => cmd.status === 'synced'))
const stats = computed(() => commandsWithStatus.value.reduce((acc, cmd) => {
  acc[cmd.status]++
  return acc
}, { added: 0, removed: 0, changed: 0, synced: 0, conflict: 0, unknown: 0 }))

const showEditorLinks = import.meta.dev
const syncFeedback = ref<{ title: string, detail?: string, failed?: boolean }>()
const pendingSync = ref(false)
async function syncCommands() {
  if (!canManage.value || pendingSync.value)
    return
  pendingSync.value = true
  syncFeedback.value = undefined
  try {
    const results = await $fetch('/api/discord/slash-command/register', { method: 'POST' })
    const failed = results.filter(result => result.error)
    syncFeedback.value = failed.length
      ? { title: 'Command sync incomplete', detail: failed.map(result => `${result.scope}: ${result.error}`).join('\n'), failed: true }
      : { title: 'Commands synced' }
    await refreshDiff()
  }
  catch (error) {
    syncFeedback.value = { title: 'Sync failed', detail: String(error), failed: true }
  }
  finally {
    pendingSync.value = false
  }
}

const statusMeta = {
  unknown: { color: 'neutral', classes: '' },
  synced: { color: 'primary', classes: '' },
  added: { color: 'success', classes: 'border-dashed border-emerald-500/40' },
  changed: { color: 'warning', classes: 'border-dashed border-amber-500/40' },
  removed: { color: 'neutral', classes: 'border-dashed border-neutral-400/40 opacity-60' },
  conflict: { color: 'error', classes: 'border-dashed border-red-500/40' },
} as const
</script>

<template>
  <div class="bg-default min-h-screen">
    <TheHeader />

    <main id="discord-main" tabindex="-1" class="mx-auto px-6 py-8 pb-24 max-w-6xl">
      <CommandsHeading :count="commandsWithStatus.length">
        <div class="flex flex-wrap items-end justify-end gap-2">
          <label class="grid gap-1 text-xs text-muted">
            Command language
            <USelect v-model="locale" :items="languages" aria-label="Command language" size="sm" class="w-40 max-w-full" />
          </label>
          <UButton
            v-if="canManage && !allSynced"
            label="Sync to Discord"
            color="primary"
            variant="solid"
            size="sm"
            class="cursor-pointer"
            :loading="pendingSync"
            :disabled="stats.conflict > 0"
            @click="syncCommands"
          />
        </div>
      </CommandsHeading>

      <div role="status" aria-atomic="true">
        <p v-if="syncFeedback" class="mb-3 border-s-2 ps-3 text-sm" :class="syncFeedback.failed ? 'border-error' : 'border-success'">
          <strong class="text-highlighted">{{ syncFeedback.title }}</strong>
          <span v-if="syncFeedback.detail" class="block whitespace-pre-line wrap-anywhere text-toned">{{ syncFeedback.detail }}</span>
        </p>
      </div>

      <!-- Status pills -->
      <p v-if="!diff || diff.menuChanges" role="status" class="mb-3 text-sm text-muted">
        {{ !diff ? (status === 'pending' ? 'Checking Discord…' : 'Remote registration status is unknown.') : 'Context menu changes are ready to sync.' }}
      </p>
      <div v-if="!allSynced" class="mb-6 flex flex-wrap gap-2">
        <template v-for="(count, key) in stats" :key="key">
          <UBadge
            v-if="count > 0"
            :color="statusMeta[key].color"
            variant="subtle"
            size="sm"
          >
            {{ count }} {{ key }}
          </UBadge>
        </template>
      </div>

      <USeparator class="mb-8" />

      <!-- Commands -->
      <div v-if="sortedCommands.length > 0" class="space-y-3">
        <CommandCard
          v-for="command in sortedCommands"
          :key="`${command.scope}/${command.name}/${command.path}`"
          :command="command"
          :class="statusMeta[command.status].classes"
        >
          <template #badges>
            <span v-if="command.scope" class="text-xs text-muted">{{ command.scope }}</span>
            <UBadge
              :color="statusMeta[command.status].color"
              variant="subtle"
              size="xs"
              :label="command.status"
            />
            <UBadge v-if="'nsfw' in command && command.nsfw" label="nsfw" color="error" variant="soft" size="xs" />
            <UBadge v-if="'guilds' in command && command.guilds" :label="command.guilds === true ? 'guild' : `guild: ${Array.isArray(command.guilds) ? command.guilds.length : 1}`" color="warning" variant="soft" size="xs" />
            <UBadge v-if="'contexts' in command && command.contexts?.length === 1" label="no DM" color="neutral" variant="outline" size="xs" />
            <UBadge v-if="'defaultMemberPermissions' in command && command.defaultMemberPermissions" label="restricted" color="warning" variant="outline" size="xs" :title="`permissions: ${command.defaultMemberPermissions}`" />
          </template>
          <template #meta>
            <div class="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
              <UBadge
                v-if="'subcommands' in command && (command.subcommands?.length ?? 0) > 0"
                :label="`${command.subcommands!.length} sub`"
                color="info" variant="soft" size="xs"
              />
              <UBadge
                v-if="getRemoteId(command)"
                label="registered" color="success" variant="soft" size="xs"
                :title="`ID: ${getRemoteId(command)}`"
              />
              <UButton
                v-if="canManage && testable(command)"
                icon="i-lucide-play"
                :aria-label="`Test /${command.displayName}`"
                :title="`Test /${command.displayName}`"
                color="neutral" variant="ghost" size="sm" square
                class="size-8 cursor-pointer justify-center pointer-coarse:size-11"
                @click="tester?.startCommand(command.name, registrationGuildId(command.scope))"
              />
            </div>
          </template>

          <template v-if="(showEditorLinks && command.path) || getRemoteId(command)" #footer>
            <div class="text-dimmed text-xs flex items-center justify-between">
              <a v-if="showEditorLinks && command.path" :href="`vscode://file${command.path}`" class="font-mono truncate hover:text-highlighted transition-colors">{{ command.path.split('/discord/commands/').pop() }}</a>
              <span v-if="getRemoteId(command)" class="font-mono shrink-0">{{ getRemoteId(command) }}</span>
            </div>
          </template>
        </CommandCard>
      </div>

      <!-- Empty state -->
      <div v-else class="py-20 text-center flex flex-col items-center justify-center">
        <div class="bg-elevated mb-4 rounded-2xl flex size-16 items-center justify-center">
          <span class="text-2xl">/</span>
        </div>
        <h3 class="text-lg font-semibold">
          No commands yet
        </h3>
        <p class="text-muted text-sm mt-1 max-w-sm">
          Create a file in <code class="bg-elevated text-xs px-1.5 py-0.5 rounded">discord/commands/</code> to get started.
        </p>
      </div>
    </main>

    <CommandTestBar v-if="canManage" ref="tester" :commands="testerCommands" :locale="locale" />
  </div>
</template>
