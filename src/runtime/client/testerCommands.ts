import type { LocalizationMap } from 'discord.js'
import type { DiscordLocale } from '../localization'
import { resolveDiscordLabel } from '../localization'

interface Named {
  name: string
  description: string
  nameLocalizations?: LocalizationMap | null
  descriptionLocalizations?: LocalizationMap | null
}

export interface TesterChoice {
  name: string
  value: string | number
  name_localizations?: LocalizationMap | null
  nameLocalizations?: LocalizationMap | null
}

export interface TesterOption extends Named {
  required: boolean
  type: number
  choices?: TesterChoice[]
  minLength?: number
  maxLength?: number
  min?: number
  max?: number
  hasAutocomplete?: boolean
}

export interface TesterCommand extends Named {
  path?: string
  commandGuildId?: string | null
  options: TesterOption[]
  subcommands?: TesterCommand[]
}

export function testerCommandRows(commands: TesterCommand[], locale?: DiscordLocale) {
  function labels(item: Named) {
    return {
      displayName: resolveDiscordLabel(item.name, item.nameLocalizations, locale),
      displayDescription: resolveDiscordLabel(item.description, item.descriptionLocalizations, locale),
    }
  }
  function row(cmd: TesterCommand, prefix: string, displayPrefix: string, commandGuildId?: string | null) {
    const display = labels(cmd)
    return {
      ...cmd,
      ...display,
      commandGuildId,
      name: prefix + cmd.name,
      displayName: displayPrefix + display.displayName,
      options: cmd.options.map(option => ({
        ...option,
        ...labels(option),
        hasAutocomplete: !!option.hasAutocomplete,
        choices: option.choices?.map(choice => ({
          ...choice,
          displayName: resolveDiscordLabel(choice.name, choice.name_localizations ?? choice.nameLocalizations, locale),
        })),
      })),
    }
  }
  const rows: ReturnType<typeof row>[] = []
  function visit(cmd: TesterCommand, prefix: string, displayPrefix: string, scope?: string | null) {
    const item = row(cmd, prefix, displayPrefix, scope)
    rows.push(item)
    for (const child of cmd.subcommands ?? [])
      visit(child, `${item.name} `, `${item.displayName} `, scope)
  }
  for (const cmd of commands)
    visit(cmd, '', '', cmd.commandGuildId)
  return rows
}

type Registration = Pick<TesterCommand, 'name' | 'path' | 'commandGuildId'>

export function findTesterRegistration<T extends Registration>(rows: T[], selected?: Registration): T | undefined {
  if (!selected)
    return
  const named = rows.filter(row => row.name === selected.name)
  const exact = named.find(row => row.commandGuildId === selected.commandGuildId)
  if (exact || !selected.path || !named.length)
    return exact
  // The hosted catalog sends project-relative paths and the registry uses absolute paths.
  const source = selected.path.replaceAll('\\', '/')
  const sameSource = named.every((row) => {
    const path = row.path?.replaceAll('\\', '/')
    return path && (path === source || path.endsWith(`/${source}`) || source.endsWith(`/${path}`))
  })
  if (!sameSource)
    return
  // A bare @guild definition has no guild ID until its registration status arrives.
  // Keep the original scope during a refresh, and never switch between known guilds.
  if (selected.commandGuildId === null || named.some(row => row.commandGuildId === null))
    return
  if (selected.commandGuildId === undefined) {
    return named.length === 1 ? named[0] : { ...named[0]!, commandGuildId: undefined }
  }
  if (named.length === 1 && named[0]?.commandGuildId === undefined)
    return { ...named[0]!, commandGuildId: selected.commandGuildId }
}

type TesterRow = ReturnType<typeof testerCommandRows>[number]

export function testerPickerItems(commands: TesterRow[]) {
  const canonical = Map.groupBy(commands, cmd => cmd.name)
  const visible = Map.groupBy(commands, cmd => cmd.displayName)
  return commands.map((cmd) => {
    const sameLabel = visible.get(cmd.displayName)!
    let scopeLabel: string | undefined
    if (canonical.get(cmd.name)!.length > 1 || sameLabel.length > 1) {
      scopeLabel = cmd.commandGuildId === null ? 'Global' : cmd.commandGuildId ? `Server ${cmd.commandGuildId}` : `/${cmd.name}`
      if (cmd.commandGuildId !== undefined && sameLabel.some(other => other !== cmd && other.commandGuildId === cmd.commandGuildId))
        scopeLabel += ` (/${cmd.name})`
    }
    return {
      name: `/${cmd.displayName}`,
      value: cmd.name,
      commandGuildId: cmd.commandGuildId,
      scopeLabel,
      description: cmd.displayDescription,
      required: cmd.options.filter(o => o.required).map(o => o.displayName),
      optional: cmd.options.filter(o => !o.required).length,
    }
  })
}

export function matchTesterCommands(items: ReturnType<typeof testerPickerItems>, query: string, group?: TesterRow) {
  const prefix = group && `/${group.displayName} `
  if (group && prefix && query.startsWith(prefix)) {
    const suffix = query.slice(prefix.length).toLowerCase()
    return items.filter(item =>
      (group.commandGuildId === undefined || item.commandGuildId === group.commandGuildId)
      && item.value.startsWith(`${group.name} `)
      && (item.value.slice(group.name.length + 1).toLowerCase().startsWith(suffix)
        || item.name.slice(prefix.length).toLowerCase().startsWith(suffix)))
  }
  const search = query.slice(1).toLowerCase()
  return items.filter(item => [item.value, item.name.slice(1)].some((name) => {
    const text = name.toLowerCase()
    return search.includes(' ') ? text.startsWith(search) : text.includes(search)
  }))
}

export function testerGroupQuery(query: string, previous?: string, current?: string) {
  if (previous && current && query.startsWith(previous))
    return current + query.slice(previous.length)
  return query
}

export function exactTesterCommand<T extends { name: string, value: string }>(items: T[], index: number, query: string) {
  const exact = (item: T) => item.name === query || `/${item.value}` === query
  const highlighted = items[index]
  return highlighted && exact(highlighted) ? highlighted : items.find(exact)
}

export function selectedSuggestionLabel(choice: TesterChoice, selectedLocale?: DiscordLocale, locale?: DiscordLocale) {
  const map = choice.nameLocalizations ?? choice.name_localizations
  // Providers can already translate the name for the locale of their request.
  if (selectedLocale !== locale && !Object.values(map ?? {}).some(Boolean))
    return String(choice.value)
  return resolveDiscordLabel(choice.name, map, locale)
}
