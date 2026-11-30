import type { SlashCommand } from '../src/types'
import { ApplicationCommandOptionType, Locale } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { discordLocales, isDiscordLocale, resolveDiscordLabel } from '../src/runtime/localization'
import { collectReferenceSource, projectReference, referenceDashboardHref, resolveReference } from '../src/utils/reference'

function command(name: string, extra: Partial<SlashCommand> = {}): SlashCommand {
  return { name, description: name, path: '/private/bot.ts', parents: [], subcommands: [], options: [], ...extra }
}

describe('command reference', () => {
  it('requires an explicit supported audience and validates membership guilds', () => {
    expect(resolveReference(undefined)).toBeUndefined()
    expect(resolveReference(false)).toBeUndefined()
    expect(resolveReference({ access: 'public' })).toEqual({ access: 'public', page: true })
    expect(resolveReference({ access: 'members', guilds: ['21', '21'], page: false })).toEqual({ access: 'members', guilds: ['21'], page: false })
    for (const invalid of [true, {}, { access: 'any' }, { access: 'public', guilds: ['21'] }, { access: 'public', page: 'yes' }, { access: 'members', guilds: [] }, { access: 'members', guilds: ['../21'] }])
      expect(() => resolveReference(invalid as never)).toThrow()
  })

  it('links to hosted Commands or the configured dashboard origin', () => {
    const local = resolveReference({ access: 'public' })!
    expect(referenceDashboardHref(local, false)).toBeUndefined()
    expect(referenceDashboardHref(local, true)).toBe('/discord/slash-commands')
    for (const dashboardOrigin of ['https://bot.example.com', 'http://localhost:3435', 'http://127.0.0.1:3435', 'http://[::1]:3435']) {
      const split = resolveReference({ access: 'public', dashboardOrigin })!
      for (const hosted of [false, true])
        expect(referenceDashboardHref(split, hosted)).toBe(`${dashboardOrigin}/discord/slash-commands`)
    }
    for (const dashboardOrigin of ['', '/discord', 'http://bot.example.com', 'https://bot.example.com/', 'https://user@bot.example.com', 'https://bot.example.com?token=secret'])
      expect(() => resolveReference({ access: 'public', dashboardOrigin })).toThrow('dashboardOrigin')
  })

  it('projects only documented fields, including on choices, nested leaves and context menus', () => {
    const option = { name: 'level', description: 'Level', type: ApplicationCommandOptionType.Integer, varname: 'internalParam', required: true, hasAutocomplete: false, min: 0, choices: [{ name: 'One', value: 1, private: 'hidden' }] } as const
    const subtree = command('tools', { subcommands: [{ ...command('list'), parents: ['sensitive-source'], options: [{ ...option, choices: [...option.choices] }], subcommands: [] }] })
    const menu = { name: 'Copy', type: 'message', path: '/private/menu', middleware: ['cooldown'] } as const
    expect(projectReference([subtree], [{ ...menu, middleware: [...menu.middleware] }], 'public')).toEqual({
      availableLocales: [],
      commands: [{ name: 'tools list', description: 'list', options: [{ name: 'level', description: 'Level', type: 'integer', required: true, hasAutocomplete: false, min: 0, choices: [{ name: 'One', value: 1 }] }] }],
      menus: [{ name: 'Copy', type: 'message' }],
    })
  })

  it('omits restricted commands, their descendants, and restricted menus from broad audiences', () => {
    const restricted = [
      command('owner', { middleware: ['ownerOnly'] }),
      command('staff', { defaultMemberPermissions: '0' }),
      command('adult', { nsfw: true }),
      command('internal', { hasRuntimeMiddleware: true }),
      command('nested', { guilds: ['123'], subcommands: [{ ...command('hidden'), parents: ['private'], subcommands: [] }] }),
    ]
    const menus = [{ type: 'user' as const, name: 'Private user info', path: 'private', hasRuntimeMiddleware: true }]
    for (const access of ['public', 'members'] as const)
      expect(projectReference(restricted, menus, access)).toEqual({ commands: [], menus: [], availableLocales: [] })
    const owner = projectReference(restricted, menus, 'private')
    expect(owner.commands).toHaveLength(5)
    expect(owner.menus).toEqual([{ name: 'Private user info', type: 'user' }])
    expect(JSON.stringify(owner)).not.toMatch(/ownerOnly|hasRuntimeMiddleware|123|sensitive-source/)
  })

  it('keeps canonical paths and typed values while resolving each localized field', () => {
    const options = [{
      name: 'level',
      description: 'Level',
      varname: 'level',
      type: ApplicationCommandOptionType.Integer as const,
      required: true,
      hasAutocomplete: false,
      nameLocalizations: { 'es-419': 'nivel' },
      choices: [{ name: 'Easy', name_localizations: { 'es-ES': 'Fácil' }, value: 1 }],
    }]
    const root = command('game', {
      nameLocalizations: { 'es-ES': 'juego' },
      subcommands: [{ ...command('start'), parents: ['game'], subcommands: [], options, descriptionLocalizations: { 'es-419': 'Empieza el juego' } }],
    })
    const menu = { name: 'Bookmark', type: 'message' as const, path: 'hidden', nameLocalizations: { 'es-ES': 'Guardar' } }
    const result = projectReference([root], [menu], 'public', 'es-419')
    expect(result).toEqual({
      availableLocales: ['es-419', 'es-ES'],
      locale: 'es-419',
      commands: [{
        name: 'game start',
        displayName: 'juego start',
        description: 'start',
        displayDescription: 'Empieza el juego',
        options: [{ name: 'level', displayName: 'nivel', description: 'Level', displayDescription: 'Level', type: 'integer', required: true, hasAutocomplete: false, choices: [{ name: 'Easy', displayName: 'Fácil', value: 1 }] }],
      }],
      menus: [{ name: 'Bookmark', displayName: 'Guardar', type: 'message' }],
    })
    const privateOnly = command('staff', {
      nameLocalizations: { ja: '秘密' },
      subcommands: [{ ...command('moderate'), parents: ['staff'], subcommands: [], guilds: ['123'] }],
    })
    const restrictedMenu = { ...menu, guilds: ['123'], nameLocalizations: { fi: 'Salainen' } }
    for (const access of ['public', 'authenticated', 'members'] as const) {
      const source = collectReferenceSource([privateOnly], [restrictedMenu], access)
      expect(source).toEqual({ availableLocales: [], commands: [], menus: [] })
      expect(JSON.stringify(source)).not.toMatch(/秘密|Salainen|123/)
    }
    const privateReference = projectReference([privateOnly], [restrictedMenu], 'private', 'ja')
    expect(privateReference.availableLocales).toEqual(['fi', 'ja'])
    expect(privateReference.commands[0]?.displayName).toBe('秘密 moderate')
    expect(JSON.stringify(privateReference)).not.toMatch(/Salainen|123|nameLocalizations/)
  })

  it('matches Discord locale codes and regional fallbacks', () => {
    expect([...discordLocales].sort()).toEqual(Object.values(Locale).sort())
    expect(isDiscordLocale('en')).toBe(false)
    expect(isDiscordLocale('es-419')).toBe(true)
    expect(resolveDiscordLabel('Default', { 'en-GB': 'UK' }, 'en-US')).toBe('UK')
    expect(resolveDiscordLabel('Default', { 'en-US': 'US' }, 'en-GB')).toBe('US')
    expect(resolveDiscordLabel('Default', { 'en-US': 'Default', 'en-GB': 'UK' }, 'en-US')).toBe('UK')
    expect(resolveDiscordLabel('Default', { 'es-419': 'Latinoamericano' }, 'es-ES')).toBe('Default')
    expect(resolveDiscordLabel('Default', { 'zh-TW': '中文' }, 'zh-CN')).toBe('Default')
  })
})
