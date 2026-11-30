import type { Locale, LocalizationMap } from 'discord.js'
import type ts from 'typescript'
import type { ContextMenu, SlashCommand, SlashCommandSubcommand, SlashCommandSubcommandGroup } from '../types'
import type { CommandSourceContext } from './collect'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { isDiscordLocale, resolveDiscordLabel } from '../runtime/localization'

type Command = SlashCommand | SlashCommandSubcommand | SlashCommandSubcommandGroup
type Target = Command | ContextMenu
interface Labels { nameLocalizations?: LocalizationMap, descriptionLocalizations?: LocalizationMap }
const chatName = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]+$/u

export function readLocalizationTags(ctx: CommandSourceContext, tags: readonly ts.JSDocTag[], file: string): Labels {
  const maps: Labels = {}
  for (const tag of tags) {
    const field = tag.tagName.text
    if (field !== 'name' && field !== 'description')
      continue
    const match = tag.comment?.toString().match(/^\.(\S+)\s(.+)$/s)
    if (!match)
      continue
    const [, locale, value] = match
    if (!isDiscordLocale(locale)) {
      ctx.logger.warn(`Unknown locale "${locale}" in @${field}.${locale} for ${file}`)
      continue
    }
    const map = maps[field === 'name' ? 'nameLocalizations' : 'descriptionLocalizations'] ??= {}
    map[locale] = value!.trim()
  }
  return maps
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be an object`)
  return value as Record<string, unknown>
}

function setFields(target: Labels, entry: Record<string, unknown>, locale: Locale, location: string) {
  for (const field of ['name', 'description'] as const) {
    if (!Object.hasOwn(entry, field))
      continue
    const value = entry[field]
    if (typeof value !== 'string')
      throw new TypeError(`${location}.${field} must be a string`)
    const map = target[field === 'name' ? 'nameLocalizations' : 'descriptionLocalizations'] ??= {}
    map[locale] = value
  }
}

function applyEntry(target: Target, raw: unknown, locale: Locale, location: string) {
  const entry = object(raw, location)
  if (!('options' in target) && (Object.hasOwn(entry, 'description') || Object.hasOwn(entry, 'options')))
    throw new Error(`${location}: Discord context menus only support translated names`)
  setFields(target, entry, locale, location)
  if (!('options' in target) || !Object.hasOwn(entry, 'options'))
    return
  for (const [key, rawOption] of Object.entries(object(entry.options, `${location}.options`))) {
    const where = `${location}.options.${key}`
    const option = target.options.find(option => option.name === key)
    if (!option)
      throw new Error(`${where}: option "${key}" not found in ${target.path}`)
    const fields = object(rawOption, where)
    setFields(option, fields, locale, where)
    if (!Object.hasOwn(fields, 'choices'))
      continue
    if (!Array.isArray(fields.choices))
      throw new TypeError(`${where}.choices must be an array of { value, name }`)
    const seen = new Set<string | number>()
    for (const rawChoice of fields.choices) {
      const { name, value } = object(rawChoice, `${where}.choices`)
      const choice = 'choices' in option && option.choices?.find(choice => choice.value === value)
      if (!choice || typeof name !== 'string')
        throw new Error(`${where}.choices: expected an existing choice value and translated name, received ${JSON.stringify(rawChoice)}`)
      if (seen.has(choice.value))
        throw new Error(`${where}.choices: duplicate value ${JSON.stringify(choice.value)}`)
      seen.add(choice.value)
      ;(choice.name_localizations ??= {})[locale] = name
    }
  }
}

function validateField(defaultValue: string, map: LocalizationMap | undefined, kind: 'command' | 'menu' | 'text', location: string) {
  let length = [...defaultValue].length
  if (map === undefined || map === null)
    return length
  for (const [locale, value] of Object.entries(object(map, location))) {
    if (!isDiscordLocale(locale))
      throw new Error(`${location}: unknown Discord locale "${locale}"`)
    // Discord allows null entries when clearing a localization.
    if (value === null)
      continue
    const max = kind === 'text' ? 100 : 32
    if (typeof value !== 'string' || !value.length || [...value].length > max)
      throw new Error(`${location} [${locale}]: expected 1–${max} characters`)
    if (kind === 'command' && (!chatName.test(value) || value.toLowerCase() !== value))
      throw new Error(`${location} [${locale}]: invalid Discord slash command or option name "${value}"`)
    length = Math.max(length, [...value].length)
  }
  return length
}

function validateCommand(command: Command): number {
  const key = command.path
  let size = validateField(command.name, command.nameLocalizations, 'command', `${key}: name`)
    + validateField(command.description, command.descriptionLocalizations, 'text', `${key}: description`)
  const siblings = [...command.subcommands, ...command.options]
  const defaults = new Map(siblings.map(sibling => [sibling.name, sibling]))
  const locales = new Set(siblings.flatMap(sibling => Object.keys(sibling.nameLocalizations ?? {})))
  for (const locale of locales) {
    if (!isDiscordLocale(locale))
      throw new Error(`${key}: unknown Discord locale "${locale}"`)
    const used = new Set<string>()
    for (const sibling of siblings) {
      const name = resolveDiscordLabel(sibling.name, sibling.nameLocalizations, locale)
      if (used.has(name) || (defaults.has(name) && defaults.get(name) !== sibling))
        throw new Error(`${key} [${locale}]: duplicate option or subcommand name "${name}"`)
      used.add(name)
    }
  }
  for (const option of command.options) {
    const where = `${key}: ${option.name}`
    size += validateField(option.name, option.nameLocalizations, 'command', where)
    size += validateField(option.description || option.name, option.descriptionLocalizations, 'text', `${where} description`)
    if ('choices' in option) {
      for (const choice of option.choices ?? []) {
        size += validateField(choice.name, choice.name_localizations ?? undefined, 'text', `${where} choice ${choice.value}`)
        if (typeof choice.value === 'string')
          size += [...choice.value].length
      }
    }
  }
  return size + command.subcommands.reduce((sum, sub) => sum + validateCommand(sub), 0)
}

export function applyCatalogLocales(ctx: CommandSourceContext, kind: 'commands' | 'context-menus') {
  const slash = kind === 'commands'
  const root = ctx.resolve.root(ctx.options.dir)
  const files = new Map<string, Target>()
  function index(target: Target) {
    const relative = path.relative(root, target.path).split(path.sep).join('/').slice(0, -3)
    files.set(relative, target)
    if ('subcommands' in target)
      target.subcommands.forEach(index)
  }
  const targets = slash ? ctx.slashCommands : ctx.contextMenus
  targets.forEach(index)
  for (const file of globSync(path.join(root, 'locales', '*.json'))) {
    const locale = path.basename(file, '.json')
    if (!isDiscordLocale(locale)) {
      if (slash)
        ctx.logger.warn(`Unknown locale "${locale}" in ${file}, skipping.`)
      continue
    }
    let catalog: Record<string, unknown>
    try {
      catalog = object(JSON.parse(readFileSync(file, 'utf8')), file)
    }
    catch (cause) {
      throw new Error(`Cannot read Discord localization catalog ${file}`, { cause })
    }
    // Apply legacy short keys first so a source-qualified entry can override a specific field.
    for (const [key, entry] of Object.entries(catalog).sort(([a], [b]) => Number(a.includes('/')) - Number(b.includes('/')))) {
      if (key.startsWith('context-menus/') !== (kind === 'context-menus'))
        continue
      let target = files.get(key)
      if (!target && !key.includes('/')) {
        const matches = ctx.slashCommands.filter(command => command.name === key)
        if (matches.length > 1)
          throw new Error(`${file}: ambiguous command "${key}". Use a source key: ${matches.map(cmd => path.relative(root, cmd.path).split(path.sep).join('/').slice(0, -3)).join(', ')}`)
        target = matches[0]
      }
      if (!target) {
        ctx.logger.warn(`Locale "${locale}": command "${key}" not found in ${file}`)
        continue
      }
      applyEntry(target, entry, locale, `${file}: ${key}`)
    }
  }

  for (const target of targets) {
    if ('options' in target) {
      if (validateCommand(target) > 8000)
        throw new Error(`${target.path}: command and localized fields exceed Discord’s 8000-character limit`)
    }
    else {
      validateField(target.name, target.nameLocalizations, 'menu', `${target.path}: name`)
    }
  }
}
