import type { LocalizationMap } from 'discord.js'
import type { DiscordLocale } from '../runtime/localization'
import type { ReferenceSource } from '../runtime/reference/project'
import type { ContextMenu, DiscordReferenceOption, DiscordReferenceOptions, NuxtDiscordOptions, SlashCommand, SlashCommandOption, SlashCommandSubcommand, SlashCommandSubcommandGroup } from '../types'
import { ApplicationCommandOptionType } from 'discord.js'
import { configuredOrigin, dashboardCommandsPath } from '../runtime/dashboard/urls'
import { isDiscordLocale } from '../runtime/localization'
import { localizeReference } from '../runtime/reference/project'

type AdminLinkOptions = Pick<DiscordReferenceOptions, 'dashboardOrigin' | 'showAdminLink'>

function resolveAdminLink({ dashboardOrigin, showAdminLink }: AdminLinkOptions): AdminLinkOptions {
  if (showAdminLink !== undefined && typeof showAdminLink !== 'boolean')
    throw new TypeError('discord.reference.showAdminLink must be a boolean.')
  if (dashboardOrigin === undefined)
    return showAdminLink === false ? { showAdminLink: false } : {}
  const url = typeof dashboardOrigin === 'string' && configuredOrigin(dashboardOrigin)
  if (!url)
    throw new Error('discord.reference.dashboardOrigin must be an HTTPS origin or an HTTP loopback origin, with no path or trailing slash.')
  const host = url.hostname.replace(/\.$/, '')
  const loopback = host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(host)
  return (showAdminLink ?? !loopback) ? { dashboardOrigin, showAdminLink: true } : { showAdminLink: false }
}

export function resolveReference(options: NuxtDiscordOptions['reference']) {
  if (options === undefined || options === false)
    return
  if (!options || !['public', 'private', 'authenticated', 'members'].includes(options.access)
    || (options.page !== undefined && typeof options.page !== 'boolean')) {
    throw new Error('discord.reference requires a valid access mode and an optional boolean page setting.')
  }
  if (Object.keys(options).some(key => !['access', 'page', 'guilds', 'dashboardOrigin', 'showAdminLink'].includes(key)))
    throw new Error('discord.reference accepts access, page, guilds, dashboardOrigin and showAdminLink.')
  const policy = { access: options.access, page: options.page ?? true, ...resolveAdminLink(options) }
  if (options.access === 'members') {
    if (options.guilds === undefined)
      return policy
    if (!Array.isArray(options.guilds) || !options.guilds.length || options.guilds.some(id => typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)))
      throw new Error('discord.reference.guilds requires Discord server IDs for members access.')
    return { ...policy, guilds: [...new Set(options.guilds)] }
  }
  if ('guilds' in options)
    throw new Error('discord.reference.guilds is used only with members access.')
  return policy
}

export function referenceDashboardHref(options: AdminLinkOptions, hostedDashboard: boolean) {
  if (options.showAdminLink === false)
    return
  if (options.dashboardOrigin)
    return new URL(dashboardCommandsPath, options.dashboardOrigin).href
  return hostedDashboard ? dashboardCommandsPath : undefined
}

type Command = SlashCommand | SlashCommandSubcommand | SlashCommandSubcommandGroup

function restricted(item: Command | ContextMenu) {
  return Boolean(item.guilds || item.hasRuntimeMiddleware
    || item.middleware?.some(name => name !== 'cooldown' && name !== 'guildOnly')
    || ('nsfw' in item && item.nsfw)
    || ('defaultMemberPermissions' in item && item.defaultMemberPermissions != null))
}

export function collectReferenceSource(commands: Command[], menus: ContextMenu[], access: DiscordReferenceOptions['access']): ReferenceSource {
  const availableLocales = new Set<DiscordLocale>()
  function translations(map?: LocalizationMap) {
    for (const [key, value] of Object.entries(map ?? {})) {
      if (isDiscordLocale(key) && value)
        availableLocales.add(key)
    }
    return map
  }
  function nameFields(item: { name: string, nameLocalizations?: LocalizationMap }) {
    return { name: item.name, nameLocalizations: translations(item.nameLocalizations) }
  }
  function projectOption(option: SlashCommandOption) {
    return {
      ...nameFields(option),
      description: option.description,
      descriptionLocalizations: translations(option.descriptionLocalizations),
      type: ApplicationCommandOptionType[option.type].toLowerCase() as DiscordReferenceOption['type'],
      required: option.required,
      hasAutocomplete: option.hasAutocomplete,
      ...'min' in option && { min: option.min },
      ...'max' in option && { max: option.max },
      ...'minLength' in option && { minLength: option.minLength },
      ...'maxLength' in option && { maxLength: option.maxLength },
      ...'choices' in option && { choices: option.choices?.map(choice => ({ name: choice.name, value: choice.value, nameLocalizations: translations(choice.name_localizations ?? undefined) })) },
    }
  }
  function leaves(tree: Command[], parents: Command[] = []): ReferenceSource['commands'] {
    return tree.flatMap((command): ReferenceSource['commands'] => {
      if (access !== 'private' && restricted(command))
        return []
      const path = [...parents, command]
      if (command.subcommands.length)
        return leaves(command.subcommands, path)
      return [{
        segments: path.map(nameFields),
        description: command.description,
        descriptionLocalizations: translations(command.descriptionLocalizations),
        options: command.options.map(projectOption),
      }]
    })
  }
  return {
    commands: leaves(commands),
    menus: menus.filter(menu => access === 'private' || !restricted(menu))
      .map(menu => ({ ...nameFields(menu), type: menu.type })),
    availableLocales: [...availableLocales].sort(),
  }
}

export function projectReference(commands: Command[], menus: ContextMenu[], access: DiscordReferenceOptions['access'], locale?: DiscordLocale) {
  return localizeReference(collectReferenceSource(commands, menus, access), locale)
}
