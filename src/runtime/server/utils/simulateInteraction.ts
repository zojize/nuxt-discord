import type { ApplicationCommandOptionChoiceData, Interaction, MessageFlagsResolvable } from 'discord.js'
import type { SlashCommandOption } from '../../../types'
import type { DiscordLocale } from '../../localization'
import type { DiscordClient } from './client'
import { Locale, MessageFlagsBitField, ApplicationCommandOptionType as OptionType } from 'discord.js'
import { createError } from 'h3'
import { isDiscordLocale } from '../../localization'

export interface SimulationRequest {
  locale?: DiscordLocale
  name: string
  commandGuildId?: string | null
  options?: Record<string, string | number | boolean>
}

export interface RecordedReply {
  content: string
  ephemeral: boolean
}

interface Payload {
  content?: string | null
  flags?: MessageFlagsResolvable
  ephemeral?: boolean
  files?: unknown[]
  embeds?: unknown[]
  components?: unknown[]
}

function readOption(option: SlashCommandOption, raw: string | number | boolean) {
  switch (option.type) {
    case OptionType.Boolean:
      if (raw === true || raw === 'true')
        return true
      if (raw === false || raw === 'false')
        return false
      throw new Error(`Choose True or False for “${option.name}”.`)
    case OptionType.Integer:
    case OptionType.Number: {
      const n = Number(raw)
      if (!String(raw).trim() || !Number.isFinite(n) || (option.type === OptionType.Integer && !Number.isInteger(n)))
        throw new Error(`Enter a valid ${option.type === OptionType.Integer ? 'integer' : 'number'} for “${option.name}”.`)
      return n
    }
    case OptionType.String: return String(raw)
    default: throw new Error(`The “${option.name}” option needs a Discord ${OptionType[option.type].toLowerCase()}. Run this command in Discord.`)
  }
}

function isPrivate(payload: Payload) {
  return payload.ephemeral === true || new MessageFlagsBitField(payload.flags).has('Ephemeral')
}

function simulationOptions(definitions: SlashCommandOption[], values: SimulationRequest['options'], focus?: { option: string, value: string }) {
  function get(name: string, required = false) {
    const definition = definitions.find(option => option.name === name)
    if (definition && focus?.option === name)
      return { name, type: definition.type, value: focus.value, focused: true }
    const raw = values && Object.hasOwn(values, name) ? values[name] : undefined
    if (definition && raw != null)
      return { name, type: definition.type, value: readOption(definition, raw) }
    if (required)
      throw new Error(`Missing option “${name}”.`)
    return null
  }
  function typed(name: string, type: OptionType, required?: boolean) {
    const option = get(name, required)
    if (option && option.type !== type)
      throw new Error(`Option “${name}” is not a ${OptionType[type].toLowerCase()}.`)
    return option?.value ?? null
  }
  return {
    get,
    getString: (name: string, required?: boolean) => typed(name, OptionType.String, required),
    getInteger: (name: string, required?: boolean) => typed(name, OptionType.Integer, required),
    getNumber: (name: string, required?: boolean) => typed(name, OptionType.Number, required),
    getBoolean: (name: string, required?: boolean) => typed(name, OptionType.Boolean, required),
    getFocused: (full?: boolean) => full && focus ? get(focus.option, true) : focus?.value,
  }
}

export async function simulateInteraction(client: DiscordClient, request: SimulationRequest, focus?: { option: string, value: string }) {
  if (request.locale !== undefined && !isDiscordLocale(request.locale))
    throw createError({ statusCode: 400, statusMessage: 'Invalid Discord locale.' })
  const parts = typeof request.name === 'string' ? request.name.trim().split(/\s+/) : []
  const [name, second, third] = parts
  const group = third ? second : null
  const leaf = third ?? second ?? null
  const messages = new Map<string, RecordedReply>()
  let nextMessageId = 0
  const notices = new Set<string>()
  let choices: ApplicationCommandOptionChoiceData[] = []
  const command = name && parts.length <= 3 && client.resolveSlashCommand(name, group, leaf, request.commandGuildId)
  if (!command)
    return { ok: false, status: 'error' as const, command: undefined, error: 'Unknown command.', replies: [], notices: [], choices }

  function record(payload: string | Payload, id: string, ephemeral?: boolean) {
    const data = typeof payload === 'string' ? { content: payload } : payload
    const previous = messages.get(id)
    messages.set(id, {
      content: data.content ?? previous?.content ?? '',
      ephemeral: previous?.ephemeral ?? ephemeral ?? isPrivate(data),
    })
    if (data.components?.length)
      notices.add('This reply has interactive controls. Use Discord to interact with them.')
    if (data.files?.length || data.embeds?.length)
      notices.add('This reply includes attachments or embeds. Open it in Discord to view them.')
    return {
      id,
      edit: async (update: Payload) => record(update, id),
      createMessageComponentCollector: () => ({ on() {}, stop() {} }),
    }
  }

  let deferredPrivate = false
  const interaction = {
    commandName: name,
    commandGuildId: request.commandGuildId,
    createdTimestamp: Date.now(),
    user: { id: 'dashboard-preview-user', displayName: 'Dashboard preview' },
    locale: request.locale ?? Locale.EnglishUS,
    channel: null,
    channelId: null,
    guild: null,
    guildId: null,
    guildLocale: null,
    member: null,
    inGuild: () => false,
    isAutocomplete: () => !!focus,
    isChatInputCommand: () => !focus,
    isMessageContextMenuCommand: () => false,
    isUserContextMenuCommand: () => false,
    options: {
      ...simulationOptions(command.options, request.options, focus),
      getSubcommandGroup: () => group,
      getSubcommand: () => leaf,
    },
    replied: false,
    deferred: false,
    get ephemeral() { return this.deferred ? deferredPrivate : messages.get('original')?.ephemeral ?? null },
    async respond(values: ApplicationCommandOptionChoiceData[]) { choices = values },
    async reply(payload: Payload) {
      this.replied = true
      return record(payload, 'original')
    },
    async deferReply(payload: Payload = {}) {
      this.deferred = true
      deferredPrivate = isPrivate(payload)
    },
    async editReply(payload: Payload) {
      this.replied = true
      return record(payload, 'original', this.deferred ? deferredPrivate : undefined)
    },
    async followUp(payload: Payload) { return record(payload, String(++nextMessageId)) },
    async deleteReply() { messages.delete('original') },
    webhook: {
      async editMessage(id: string, payload: Payload) {
        if (!messages.has(id))
          throw new Error('The dashboard can only edit messages from this preview.')
        return record(payload, id)
      },
    },
    async showModal() { throw new Error('This command opens a modal. Submit it in Discord.') },
  }

  const result = await client.dispatchInteraction(interaction as unknown as Interaction, { simulation: true })
  try {
    return { ok: result.status === 'ok', status: result.status, command: parts.join(' '), error: result.detail, replies: [...messages.values()], notices: [...notices], choices }
  }
  finally { result.dispose() }
}
