import type { ContextMenu, DiscordCommandReference, DiscordReferenceOption, DiscordReferenceOptions, NuxtDiscordOptions, SlashCommand, SlashCommandOption, SlashCommandSubcommand, SlashCommandSubcommandGroup } from '../types'
import { ApplicationCommandOptionType } from 'discord.js'

export function resolveReference(options: NuxtDiscordOptions['reference']) {
  if (options === undefined || options === false)
    return
  if (!options || !['public', 'private', 'authenticated', 'members'].includes(options.access)
    || (options.page !== undefined && typeof options.page !== 'boolean')) {
    throw new Error('discord.reference requires a valid access mode and an optional boolean page setting.')
  }
  if (Object.keys(options).some(key => !['access', 'page', 'guilds'].includes(key)))
    throw new Error('discord.reference accepts access, page and guilds.')
  if (options.access === 'members') {
    if (options.guilds === undefined)
      return { access: options.access, page: options.page ?? true }
    if (!Array.isArray(options.guilds) || !options.guilds.length || options.guilds.some(id => typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)))
      throw new Error('discord.reference.guilds requires Discord server IDs for members access.')
    return { access: options.access, page: options.page ?? true, guilds: [...new Set(options.guilds)] }
  }
  if ('guilds' in options)
    throw new Error('discord.reference.guilds is used only with members access.')
  return { access: options.access, page: options.page ?? true }
}

type Command = SlashCommand | SlashCommandSubcommand | SlashCommandSubcommandGroup

function restricted(item: Command | ContextMenu) {
  return Boolean(item.guilds || item.hasRuntimeMiddleware
    || item.middleware?.some(name => name !== 'cooldown' && name !== 'guildOnly')
    || ('nsfw' in item && item.nsfw)
    || ('defaultMemberPermissions' in item && item.defaultMemberPermissions != null))
}

function projectOption(option: SlashCommandOption): DiscordReferenceOption {
  const type = ApplicationCommandOptionType[option.type].toLowerCase() as DiscordReferenceOption['type']
  return {
    name: option.name,
    description: option.description,
    type,
    required: option.required,
    hasAutocomplete: option.hasAutocomplete,
    ...'min' in option && { min: option.min },
    ...'max' in option && { max: option.max },
    ...'minLength' in option && { minLength: option.minLength },
    ...'maxLength' in option && { maxLength: option.maxLength },
    ...'choices' in option && { choices: option.choices?.map(({ name, value }) => ({ name, value })) },
  }
}

export function projectReference(commands: Command[], menus: ContextMenu[], access: DiscordReferenceOptions['access']): DiscordCommandReference {
  function leaves(tree: Command[], prefix = ''): DiscordCommandReference['commands'] {
    return tree.flatMap((command) => {
      if (access !== 'private' && restricted(command))
        return []
      const name = prefix + command.name
      return command.subcommands.length
        ? leaves(command.subcommands, `${name} `)
        : [{ name, description: command.description, options: command.options.map(projectOption) }]
    })
  }
  return {
    commands: leaves(commands).sort((a, b) => a.name.localeCompare(b.name)),
    menus: menus.filter(menu => access === 'private' || !restricted(menu))
      .map(({ name, type }) => ({ name, type }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}
