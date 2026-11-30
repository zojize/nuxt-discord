<script lang="ts" setup>
import type { PickerItem } from './CommandPicker.vue'
import type { ChatEntry } from './CommandTranscript.vue'
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { useCommandSuggestions } from '../useCommandSuggestions'
import { useComposerViewport } from '../useComposerViewport'
import ChatAvatar from './ChatAvatar.vue'
import CommandPicker from './CommandPicker.vue'
import CommandTranscript from './CommandTranscript.vue'

interface Option {
  name: string
  description: string
  required: boolean
  type: number
  choices?: { name: string, value: string | number }[]
  minLength?: number
  maxLength?: number
  min?: number
  max?: number
  hasAutocomplete?: boolean
}
interface Command {
  commandGuildId?: string | null
  name: string
  description: string
  options: Option[]
  subcommands?: Command[]
}
interface TestResult {
  ephemeral?: boolean
  ok: boolean
  response?: string
  responses?: string[]
  replies?: { content: string, ephemeral: boolean }[]
  notices?: string[]
  error?: string
}
interface TestRequest {
  commandGuildId?: string | null
  name: string
  options: Record<string, string>
}
const props = defineProps<{
  commands: Command[]
  channel?: boolean
  search?: string
  pinned?: boolean
  suggest?: (command: string, option: string, value: string) => NonNullable<Option['choices']>
  execute?: (body: TestRequest) => TestResult | Promise<TestResult>
}>()
const id = useId()
const viewportStyle = useComposerViewport()
const input = ref<HTMLInputElement>()
const query = ref('')
const open = ref(false)
const command = ref<Command>()
const groupFilter = ref<{ prefix: string, commandGuildId?: string | null }>()
const values = ref<Record<string, string>>({})
const selectedChoices = ref<Record<string, PickerItem>>({})
const fields = new Map<string, HTMLInputElement>()
const optionalButton = ref<HTMLButtonElement>()
const runButton = ref<HTMLButtonElement>()
const addedOptions = ref<string[]>([])
const pickingOption = ref(false)
const focusIndex = ref(0)
const index = ref(0)
const entries = ref<ChatEntry[]>([])
let sequence = 0
const more = ref(false)
const emojis = ref(false)
const emojiChoices = ['😀', '😂', '❤️', '👍', '🎉', '👋', '✨', '🤖']

const showChoices = ref(true)

function leaves(commands: Command[], prefix = '', parentGuild?: string | null): Command[] {
  return commands.flatMap((cmd) => {
    const name = prefix + cmd.name
    const commandGuildId = prefix ? parentGuild : cmd.commandGuildId
    return cmd.subcommands?.length ? leaves(cmd.subcommands, `${name} `, commandGuildId) : [{ ...cmd, name, commandGuildId }]
  })
}
const commands = computed(() => leaves(props.commands))
const duplicateNames = computed(() => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const cmd of commands.value) {
    if (seen.has(cmd.name))
      duplicates.add(cmd.name)
    seen.add(cmd.name)
  }
  return duplicates
})
const visibleOptions = computed(() => command.value?.options.filter(o => o.required || addedOptions.value.includes(o.name)) ?? [])
const remainingOptions = computed(() => command.value?.options.filter(o => !o.required && !addedOptions.value.includes(o.name)) ?? [])
const option = computed(() => visibleOptions.value[focusIndex.value])
const value = computed(() => values.value[option.value?.name ?? ''] ?? '')
const searchText = computed(() => option.value ? inputValue(option.value.name) : '')
const suggestionRequest = computed(() => {
  const cmd = command.value
  const opt = option.value
  if (cmd && opt?.hasAutocomplete && !opt.choices?.length && showChoices.value && !pickingOption.value) {
    return { command: cmd.name, commandGuildId: cmd.commandGuildId, option: opt.name, value: searchText.value, options: { ...values.value } }
  }
  return undefined
})
const { suggestions, status: suggestionStatus } = useCommandSuggestions(suggestionRequest, (body, signal) =>
  props.suggest
    ? props.suggest(body.command, body.option, body.value)
    : $fetch<NonNullable<Option['choices']>>('/api/discord/slash-command/autocomplete', { method: 'POST', body, signal }))
const matches = computed<PickerItem[]>(() => commands.value.filter((cmd) => {
  const search = query.value.slice(1).toLowerCase()
  if (groupFilter.value && search.startsWith(groupFilter.value.prefix) && cmd.commandGuildId !== groupFilter.value.commandGuildId)
    return false
  return search.includes(' ') ? cmd.name.startsWith(search) : cmd.name.includes(search)
}).map(cmd => ({
  name: `/${cmd.name}`,
  value: cmd.name,
  commandGuildId: cmd.commandGuildId,
  scopeLabel: duplicateNames.value.has(cmd.name) ? cmd.commandGuildId ? `Server ${cmd.commandGuildId}` : 'Global' : undefined,
  description: cmd.description,
  required: cmd.options.filter(o => o.required).map(o => o.name),
  optional: cmd.options.filter(o => !o.required).length,
})))
const choices = computed<PickerItem[]>(() => {
  const fixed = option.value?.choices ?? (option.value?.type === 5 ? [{ name: 'True', value: 'true' }, { name: 'False', value: 'false' }] : undefined)
  return (fixed?.filter(c => c.name.toLowerCase().includes(searchText.value.toLowerCase())) ?? suggestions.value).map(c => ({ name: c.name, value: String(c.value) }))
})
const picking = computed(() => command.value ? pickingOption.value || (showChoices.value && !!option.value && (option.value.hasAutocomplete || !!option.value.choices?.length || option.value.type === 5)) : open.value && query.value.startsWith('/'))
const items = computed<PickerItem[]>(() => pickingOption.value
  ? remainingOptions.value.map(o => ({ name: o.name, value: o.name, description: o.description }))
  : command.value ? choices.value : matches.value)
const pickerLabel = computed(() => {
  if (!command.value)
    return query.value.length > 1 ? `Commands matching ${query.value}` : 'nuxt-discord'
  return !pickingOption.value && searchText.value ? `Options matching ${searchText.value}` : 'Options'
})
const pickerStatus = computed(() => {
  if (!command.value)
    return 'No commands found'
  if (suggestionStatus.value === 'loading')
    return ''
  if (suggestionStatus.value === 'error')
    return 'Couldn’t load options.'
  return 'No options match your search'
})
const activeId = computed(() => picking.value && items.value[index.value] ? `${id}-${index.value}` : undefined)

watch([command, option, value], () => {
  index.value = 0
})
function inputValue(name: string) {
  return selectedChoices.value[name]?.name ?? values.value[name] ?? ''
}
function updateValue(name: string, text: string) {
  delete selectedChoices.value[name]
  values.value[name] = text
  showChoices.value = true
  fields.get(name)?.setCustomValidity('')
}
function insertEmoji(emoji: string) {
  emojis.value = false
  if (command.value && option.value) {
    updateValue(option.value.name, inputValue(option.value.name) + emoji)
    focusField(focusIndex.value)
  }
  else {
    query.value += emoji
    nextTick(() => input.value?.focus({ preventScroll: true }))
  }
}

function sendText() {
  if (!query.value.trim() || query.value.startsWith('/'))
    return
  entries.value.push({ id: ++sequence, at: new Date(), messages: [query.value], state: 'sent' })
  cancel()
}
function focusField(i: number) {
  nextTick(() => {
    const opt = visibleOptions.value[i]
    if (opt)
      fields.get(opt.name)?.focus({ preventScroll: true })
    else runButton.value?.focus({ preventScroll: true })
  })
}
function choose(item: PickerItem) {
  if (pickingOption.value) {
    addedOptions.value.push(item.value)
    pickingOption.value = false
    focusField(visibleOptions.value.findIndex(o => o.name === item.value))
    return
  }
  if (command.value && option.value) {
    values.value[option.value.name] = item.value
    selectedChoices.value[option.value.name] = item
    showChoices.value = false
    focusField(focusIndex.value + 1)
    return
  }
  startCommand(item.value, item.commandGuildId)
}
function startCommand(name: string, commandGuildId?: string | null) {
  const leavesInScope = commands.value.filter(cmd => cmd.commandGuildId === commandGuildId)
  const leaf = leavesInScope.find(cmd => cmd.name === name)
  if (!leaf) {
    if (leavesInScope.some(cmd => cmd.name.startsWith(`${name} `))) {
      browse()
      groupFilter.value = { prefix: `${name} `, commandGuildId }
      query.value = `/${name} `
    }
    return
  }
  command.value = leaf
  for (const field of fields.values())
    field.setCustomValidity('')
  query.value = ''
  values.value = {}
  selectedChoices.value = {}
  addedOptions.value = []
  focusIndex.value = 0
  index.value = 0
  open.value = false
  showChoices.value = true
  more.value = false
  emojis.value = false
  pickingOption.value = !visibleOptions.value.length && !!remainingOptions.value.length
  if (pickingOption.value)
    nextTick(() => optionalButton.value?.focus({ preventScroll: true }))
  else
    focusField(0)
}
defineExpose({ startCommand })
function cancel() {
  groupFilter.value = undefined
  command.value = undefined
  pickingOption.value = false
  query.value = ''
  open.value = false
  nextTick(() => input.value?.focus({ preventScroll: true }))
}
function browse() {
  more.value = false
  cancel()
  query.value = '/'
  index.value = 0
  open.value = true
}
async function send() {
  const cmd = command.value
  if (!cmd)
    return
  const missing = visibleOptions.value.findIndex(o => o.required && !values.value[o.name]?.trim())
  if (missing >= 0) {
    focusField(missing)
    fields.get(visibleOptions.value[missing]!.name)?.reportValidity()
    return
  }
  for (const [i, opt] of visibleOptions.value.entries()) {
    const field = fields.get(opt.name)
    const raw = values.value[opt.name]?.trim()
    if (!field || !raw)
      continue
    let error = ''
    if (opt.choices?.length && !opt.choices.some(choice => String(choice.value) === values.value[opt.name])) {
      error = 'Select one of the listed choices.'
    }
    else if (opt.type === 3 && opt.minLength !== undefined && values.value[opt.name]!.length < opt.minLength) {
      error = `Enter at least ${opt.minLength} characters.`
    }
    else if (opt.type === 3 && opt.maxLength !== undefined && values.value[opt.name]!.length > opt.maxLength) {
      error = `Enter at most ${opt.maxLength} characters.`
    }
    else if (opt.type === 4 || opt.type === 10) {
      const n = Number(raw)
      if (!Number.isFinite(n) || (opt.type === 4 && !Number.isInteger(n)))
        error = opt.type === 4 ? 'Enter an integer.' : 'Enter a number.'
      else if (opt.min !== undefined && n < opt.min)
        error = `Enter a number greater than or equal to ${opt.min}.`
      else if (opt.max !== undefined && n > opt.max)
        error = `Enter a number less than or equal to ${opt.max}.`
    }
    field.setCustomValidity(error)
    if (!field.validity.valid) {
      focusField(i)
      field.reportValidity()
      return
    }
  }
  const body = { name: cmd.name, commandGuildId: cmd.commandGuildId, options: Object.fromEntries(Object.entries(values.value).filter(([,v]) => v !== '')) }
  const invocation = { name: cmd.name, options: Object.fromEntries(Object.keys(body.options).map(name => [name, inputValue(name)])) }
  const entry = reactive<ChatEntry>({ id: ++sequence, at: new Date(), invocation, state: 'pending', messages: [] })
  entries.value.push(entry)
  cancel()
  try {
    const result = props.execute
      ? await props.execute(body)
      : await $fetch<TestResult>('/api/discord/slash-command/test', { method: 'POST', body })
    if (!result.ok)
      throw new Error(result.error || 'The application did not respond')
    const [initial, ...followUps] = result.replies ?? []
    entry.messages = initial ? [initial.content] : result.responses?.length ? result.responses : [result.response ?? 'Command completed without a reply.']
    entry.ephemeral = initial?.ephemeral ?? result.ephemeral
    entry.notices = result.notices
    entry.state = 'sent'
    const position = entries.value.findIndex(message => message.id === entry.id)
    if (position >= 0 && followUps.length) {
      entries.value.splice(position + 1, 0, ...followUps.map(reply => ({
        id: ++sequence,
        at: entry.at,
        bot: true,
        state: 'sent' as const,
        messages: [reply.content],
        ephemeral: reply.ephemeral,
      })))
    }
  }
  catch (error) {
    entry.messages = [error instanceof Error ? error.message : String(error)]
    entry.ephemeral = true
    entry.state = 'error'
  }
}
function keydown(e: KeyboardEvent) {
  if (e.isComposing)
    return
  if (!command.value && picking.value && e.key === ' ') {
    const exact = matches.value[index.value]?.name === query.value ? matches.value[index.value] : matches.value.find(item => item.name === query.value)
    if (!exact)
      return
    e.preventDefault()
    choose(exact)
  }
  else if (picking.value && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    index.value = Math.max(0, Math.min(items.value.length - 1, index.value + (e.key === 'ArrowDown' ? 1 : -1)))
  }
  else if (picking.value && !e.shiftKey && (e.key === 'Enter' || e.key === 'Tab') && items.value[index.value]) {
    e.preventDefault()
    choose(items.value[index.value]!)
  }
  else if (e.key === 'Escape') {
    e.preventDefault()
    if (pickingOption.value)
      pickingOption.value = false
    else if (command.value && picking.value)
      showChoices.value = false
    else cancel()
  }
  else if (e.key === 'Enter' && command.value) {
    e.preventDefault()
    if (suggestionStatus.value !== 'loading')
      send()
  }
  else if (e.key === 'Enter' && !command.value) {
    e.preventDefault()
    sendText()
  }
  else if (e.key === 'Backspace' && command.value && !value.value) {
    e.preventDefault()
    if (option.value && !option.value.required) {
      const name = option.value.name
      addedOptions.value = addedOptions.value.filter(added => added !== name)
      delete values.value[name]
      delete selectedChoices.value[name]
      focusIndex.value = -1
      pickingOption.value = true
      index.value = 0
      nextTick(() => optionalButton.value?.focus({ preventScroll: true }))
    }
    else if (focusIndex.value > 0) {
      focusField(focusIndex.value - 1)
    }
    else {
      cancel()
    }
  }
}
function focusOption(i: number) {
  pickingOption.value = false
  focusIndex.value = i
  showChoices.value = true
  index.value = 0
}
function setField(name: string, el: unknown) {
  if (el instanceof HTMLInputElement)
    fields.set(name, el)
  else fields.delete(name)
}
</script>

<template>
  <section aria-label="Command tester" :style="viewportStyle" class="flex min-w-0 flex-col font-chat text-base leading-[1.375] text-chat-text [font-size-adjust:0.478]" :class="channel ? 'channel-tester min-h-0 flex-1' : 'fixed inset-x-[max(12px,calc((100vw-72rem)/2+24px))] bottom-[calc(0.75rem+var(--keyboard-inset,0px))] z-40'">
    <CommandTranscript :entries="entries" :channel="!!channel" :search="search" :pinned="pinned" interactive @dismiss="id => entries = entries.filter(entry => entry.id !== id)">
      <slot />
    </CommandTranscript>
    <div class="relative shrink-0" :class="channel ? 'mx-2 mt-2 mb-[calc(max(.5rem,env(safe-area-inset-bottom))+var(--keyboard-inset,0px))]' : ''">
      <CommandPicker v-if="picking" :id="id" :label="pickerLabel" :status="pickerStatus" :loading="suggestionStatus === 'loading'" :commands="!command" :searching="!command && query.length > 1" :index="index" :items="items" @choose="choose" @highlight="index = $event" />
      <div class="rounded-lg border border-chat-line bg-chat-field">
        <div v-if="command" class="flex min-h-9 items-center gap-2 rounded-t-lg border-b border-chat-line bg-chat-panel px-4 text-sm text-chat-muted">
          <strong class="text-chat-text">{{ option?.name ?? `/${command.name}` }}</strong>{{ option?.description ?? command.description }}
          <button type="button" aria-label="Cancel command" class="ml-auto grid size-7 cursor-pointer place-items-center rounded-full hover:text-chat-text" @click="cancel">
            <UIcon name="i-lucide-circle-x" class="size-4" />
          </button>
        </div>
        <div class="relative flex min-h-14 items-center gap-2 px-3 sm:gap-3 sm:px-4" :class="{ 'pointer-coarse:pe-14': command }">
          <UPopover v-if="!command" v-model:open="more" :content="{ side: 'top', align: 'start' }" :ui="{ content: 'rounded-lg bg-chat-panel p-1.5 text-chat-text font-chat ring-chat-line' }">
            <button type="button" aria-label="More message options" class="mr-1.5 grid size-7 shrink-0 cursor-pointer place-items-center text-chat-muted hover:text-chat-text">
              <UIcon name="i-lucide-plus" class="size-6" />
            </button>
            <template #content>
              <button type="button" class="block w-full cursor-pointer rounded px-3 py-1 text-left hover:bg-chat-hover" @click="browse">
                Browse commands
              </button>
              <button v-if="entries.length" type="button" class="block w-full cursor-pointer rounded px-3 py-1 text-left hover:bg-chat-hover" @click="entries = []; more = false">
                Clear local history
              </button>
            </template>
          </UPopover>
          <ChatAvatar v-else class="mr-2 size-[1.375rem] sm:mr-3" />
          <input v-if="!command" ref="input" v-model="query" class="min-w-0 flex-1 bg-transparent py-3 outline-none placeholder:text-chat-faint" placeholder="Message #command-testing" aria-label="Message #command-testing" role="combobox" aria-autocomplete="list" :aria-controls="picking ? id : undefined" :aria-expanded="picking" :aria-activedescendant="activeId" autocomplete="off" @input="open = true; index = 0" @focus="open = true" @blur="open = false" @keydown="keydown">
          <div v-else class="flex min-w-0 flex-1 flex-wrap items-center gap-2 py-2">
            <strong class="font-semibold">/{{ command.name }}</strong>
            <label v-for="(opt, i) in visibleOptions" :key="opt.name" class="inline-flex max-w-full items-stretch overflow-hidden rounded-sm border border-chat-faint/60 text-base leading-[1.375] focus-within:border-chat-link">
              <span class="bg-chat-field px-2">{{ opt.name }}</span>
              <span class="inline-grid min-w-[1.25rem] max-w-[min(45vw,28rem)] grid-cols-[minmax(0,1fr)]">
                <span aria-hidden="true" class="invisible col-start-1 row-start-1 whitespace-pre px-1.5">{{ inputValue(opt.name) || ' ' }}</span>
                <input :ref="el => setField(opt.name, el)" :value="inputValue(opt.name)" size="1" :required="opt.required" :minlength="selectedChoices[opt.name] ? undefined : opt.minLength" :maxlength="selectedChoices[opt.name] ? undefined : opt.maxLength" :aria-label="opt.name" role="combobox" aria-autocomplete="list" :aria-expanded="i === focusIndex && picking && !pickingOption" :aria-controls="picking && i === focusIndex ? id : undefined" :aria-activedescendant="i === focusIndex ? activeId : undefined" class="col-start-1 row-start-1 w-full min-w-0 bg-chat-hover px-1.5 outline-none" autocomplete="off" @focus="focusOption(i)" @input="updateValue(opt.name, ($event.target as HTMLInputElement).value)" @blur="showChoices = false" @keydown="keydown">
              </span>
            </label>
            <button v-if="remainingOptions.length" ref="optionalButton" type="button" role="combobox" aria-label="Add optional argument" aria-haspopup="listbox" :aria-activedescendant="pickingOption ? activeId : undefined" :aria-expanded="pickingOption" :aria-controls="pickingOption ? id : undefined" class="cursor-pointer rounded px-1 text-sm text-chat-muted hover:bg-chat-hover" @focus="showChoices = false" @blur="pickingOption = false" @click="pickingOption = !pickingOption; index = 0" @keydown="pickingOption && keydown($event)">
              +{{ remainingOptions.length }} optional
            </button>
            <button ref="runButton" type="button" aria-label="Run command" class="grid h-5 w-px shrink-0 place-items-center focus-visible:bg-chat-text focus-visible:outline-none pointer-coarse:absolute pointer-coarse:end-1.5 pointer-coarse:top-1/2 pointer-coarse:size-11 pointer-coarse:-translate-y-1/2 pointer-coarse:rounded pointer-coarse:text-chat-link pointer-coarse:focus-visible:bg-chat-hover pointer-coarse:focus-visible:outline-solid" @pointerdown.prevent @focus="focusIndex = -1; showChoices = false" @click="send" @keydown.esc="cancel">
              <UIcon name="i-lucide-send-horizontal" class="hidden size-5 pointer-coarse:block" />
            </button>
          </div>
          <div class="flex shrink-0 items-center gap-3 text-chat-muted sm:gap-4">
            <UPopover v-if="!command || option" v-model:open="emojis" :content="{ side: 'top', align: 'end' }" :ui="{ content: 'grid grid-cols-4 gap-1 rounded-lg bg-chat-panel p-2 ring-chat-line' }">
              <button type="button" aria-label="Add emoji" class="grid size-6 cursor-pointer place-items-center hover:text-chat-text">
                <UIcon name="i-lucide-smile" class="size-5" />
              </button>
              <template #content>
                <button v-for="emoji in emojiChoices" :key="emoji" type="button" class="size-9 cursor-pointer rounded text-xl hover:bg-chat-hover" @click="insertEmoji(emoji)">
                  {{ emoji }}
                </button>
              </template>
            </UPopover>
            <button v-if="!command" type="button" aria-label="Browse commands" class="grid size-6 cursor-pointer place-items-center hover:text-chat-text" @click="browse">
              <UIcon name="i-lucide-shapes" class="size-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.channel-tester {
  container-type: size;
  /* The popup sits above its composer. Reserve its actual height and margins. */
  --picker-space: calc(100cqh - 100% - var(--keyboard-inset, 0px) - 1.5rem);
}
</style>
