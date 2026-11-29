import type { SlashCommand } from '../src/types'
import { ApplicationCommandOptionType } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { projectReference, referenceDashboardHref, resolveReference } from '../src/utils/reference'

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
      expect(projectReference(restricted, menus, access)).toEqual({ commands: [], menus: [] })
    const owner = projectReference(restricted, menus, 'private')
    expect(owner.commands).toHaveLength(5)
    expect(owner.menus).toEqual([{ name: 'Private user info', type: 'user' }])
    expect(JSON.stringify(owner)).not.toMatch(/ownerOnly|hasRuntimeMiddleware|123|sensitive-source/)
  })
})
