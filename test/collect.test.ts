import type { NuxtDiscordContext, SlashCommand } from '../src/types'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ApplicationCommandOptionType } from 'discord.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { planRegistrations } from '../src/runtime/registration'
import collectSlashCommands, { processCommandFile, processSubcommands } from '../src/utils/collect'
import { projectReference } from '../src/utils/reference'

function createMockContext(commandsDir: string): NuxtDiscordContext {
  return {
    nuxt: {} as any,
    options: { dir: 'discord' } as any,
    slashCommands: [],
    contextMenus: [],
    listeners: [],
    resolve: {
      root: (...parts: string[]) => path.resolve(commandsDir, '..', '..', ...parts),
      module: vi.fn() as any,
    },
    logger: {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as any,
  }
}

function writeCommand(dir: string, filename: string, content: string): string {
  const filePath = path.join(dir, filename)
  const dirPath = path.dirname(filePath)
  fs.mkdirSync(dirPath, { recursive: true })
  fs.writeFileSync(filePath, content)
  return filePath
}

describe('collect', () => {
  let tmpDir: string
  let commandsDir: string
  let ctx: NuxtDiscordContext

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-discord-test-'))
    commandsDir = path.join(tmpDir, 'discord', 'commands')
    fs.mkdirSync(commandsDir, { recursive: true })
    ctx = createMockContext(commandsDir)
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe('processCommandFile', () => {
    it('uses the final command name as its registration description when omitted', () => {
      const file = writeCommand(commandsDir, 'plain.ts', 'export default () => "ok"')
      expect(processCommandFile(ctx, file)?.description).toBe('plain')
      const renamed = writeCommand(commandsDir, 'another.ts', 'export default () => { describeCommand({ name: "renamed" }); return "ok" }')
      expect(processCommandFile(ctx, renamed)?.description).toBe('renamed')
    })

    it('rejects unknown guards even in an earlier JSDoc block', () => {
      const file = writeCommand(commandsDir, 'protected.ts', '/** @middleware missing */\n/** @middleware ownerOnly */\nexport default () => 1')
      expect(() => processCommandFile(ctx, file)).toThrow(`Unknown @middleware "missing" in ${file}`)
    })

    it('should parse a simple arrow function command', () => {
      const file = writeCommand(commandsDir, 'ping.ts', `
/**
 * @name ping
 * @description Responds with pong
 */
export default () => {
  return 'pong!'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.name).toBe('ping')
      expect(command!.description).toBe('Responds with pong')
      expect(command!.options).toEqual([])
    })

    it('should parse a named function declaration', () => {
      const file = writeCommand(commandsDir, 'hello.ts', `
/**
 * @description Says hello
 */
export default function greet() {
  return 'hello!'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.name).toBe('greet')
      expect(command!.description).toBe('Says hello')
    })

    it('should use filename as fallback name', () => {
      const file = writeCommand(commandsDir, 'mycommand.ts', `
/**
 * @description A command
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.name).toBe('mycommand')
    })

    it('should use JSDoc body text as description', () => {
      const file = writeCommand(commandsDir, 'simple.ts', `
/** A simple command that does things */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.description).toBe('A simple command that does things')
    })

    it('should prefer @description tag over body text', () => {
      const file = writeCommand(commandsDir, 'prio.ts', `
/**
 * Body text description
 * @description Tag description wins
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.description).toBe('Tag description wins')
    })

    it('should parse @nsfw tag', () => {
      const file = writeCommand(commandsDir, 'adult.ts', `
/**
 * @description An NSFW command
 * @nsfw
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.nsfw).toBe(true)
    })

    it('should parse @nsfw false', () => {
      const file = writeCommand(commandsDir, 'safe.ts', `
/**
 * @description A safe command
 * @nsfw false
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.nsfw).toBe(false)
    })

    it('should parse @dm false to restrict to guild-only', () => {
      const file = writeCommand(commandsDir, 'guild.ts', `
/**
 * @description Guild only command
 * @dm false
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.contexts).toEqual([0]) // Guild only
    })

    it('should parse @dm to allow DMs', () => {
      const file = writeCommand(commandsDir, 'everywhere.ts', `
/**
 * @description Available everywhere
 * @dm
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.contexts).toEqual([0, 1, 2])
    })

    it('should parse @defaultMemberPermissions', () => {
      const file = writeCommand(commandsDir, 'admin.ts', `
/**
 * @description Admin only
 * @defaultMemberPermissions 8
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.defaultMemberPermissions).toBe('8')
    })

    it('should parse bare @guild tag as true', () => {
      const file = writeCommand(commandsDir, 'guildcmd.ts', `
/**
 * @description Guild-only command
 * @guild
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.guilds).toBe(true)
    })

    it('should parse @guild with specific ID', () => {
      const file = writeCommand(commandsDir, 'specific.ts', `
/**
 * @description Specific guild command
 * @guild 123456789012345678
 */
export default () => 'ok'
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.guilds).toEqual(['123456789012345678'])
    })

    it('should parse multiple @guild tags as array of IDs', () => {
      const file = writeCommand(commandsDir, 'multi.ts', `
/**
 * @description Multi-guild command
 * @guild 111111111111111111
 * @guild 222222222222222222
 */
export default () => 'ok'
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.guilds).toEqual(['111111111111111111', '222222222222222222'])
    })

    it('should not set guilds when @guild tag is absent', () => {
      const file = writeCommand(commandsDir, 'globalcmd.ts', `
/**
 * @description Global command
 */
export default () => {
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.guilds).toBeUndefined()
    })

    it('should parse inline @name.ja localization', () => {
      const file = writeCommand(commandsDir, 'i18ncmd.ts', `
/**
 * A command
 * @name.ja ピング
 * @description.ja ポンと返す
 * @description.fr Renvoie pong
 */
export default () => 'pong'
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.nameLocalizations).toEqual({ ja: 'ピング' })
      expect(command!.descriptionLocalizations).toEqual({ ja: 'ポンと返す', fr: 'Renvoie pong' })
    })

    it('should warn on invalid inline locale', () => {
      const file = writeCommand(commandsDir, 'badlocale.ts', `
/**
 * @description.xx Bad locale
 */
export default () => 'ok'
`)
      processCommandFile(ctx, file)
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Unknown locale "xx"'),
      )
    })

    it('should parse string parameters', () => {
      const file = writeCommand(commandsDir, 'greet.ts', `
/**
 * @name greet
 * @description Greet someone
 * @param name The person to greet
 */
export default (name: string) => {
  return \`Hello \${name}!\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options).toHaveLength(1)
      expect(command!.options[0]).toMatchObject({
        name: 'name',
        type: ApplicationCommandOptionType.String,
        description: 'The person to greet',
        required: true,
        varname: 'name',
      })
    })

    it('should parse number parameters', () => {
      const file = writeCommand(commandsDir, 'add.ts', `
/**
 * @name add
 * @description Add two numbers
 * @param a First number
 * @param b Second number
 */
export default (a: number, b: number) => {
  return \`\${a + b}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options).toHaveLength(2)
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Number)
      expect(command!.options[1]!.type).toBe(ApplicationCommandOptionType.Number)
    })

    it('should parse integer parameters', () => {
      const file = writeCommand(commandsDir, 'roll.ts', `
/**
 * @name roll
 * @description Roll a die
 * @param sides Number of sides
 */
export default (sides: integer) => {
  return \`Rolled: \${sides}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Integer)
    })

    it('should parse boolean parameters', () => {
      const file = writeCommand(commandsDir, 'toggle.ts', `
/**
 * @name toggle
 * @description Toggle something
 * @param enabled Whether to enable
 */
export default (enabled: boolean) => {
  return \`Set to \${enabled}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Boolean)
    })

    it('should parse User parameters', () => {
      const file = writeCommand(commandsDir, 'ban.ts', `
/**
 * @name ban
 * @description Ban a user
 * @param target The user to ban
 */
export default (target: User) => {
  return \`Banned \${target}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.User)
    })

    it('should parse Role parameters', () => {
      const file = writeCommand(commandsDir, 'assign.ts', `
/**
 * @name assign
 * @description Assign a role
 * @param role The role to assign
 */
export default (role: Role) => {
  return \`Assigned \${role}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Role)
    })

    it('should parse Mentionable parameters', () => {
      const file = writeCommand(commandsDir, 'mention.ts', `
/**
 * @name mention
 * @description Mention someone
 * @param target The target to mention
 */
export default (target: Mentionable) => {
  return \`Mentioned \${target}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Mentionable)
    })

    it('should parse Attachment parameters', () => {
      const file = writeCommand(commandsDir, 'upload.ts', `
/**
 * @name upload
 * @description Upload a file
 * @param file The file to upload
 */
export default (file: Attachment) => {
  return \`Uploaded \${file}\`
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.Attachment)
    })

    it('preserves a defaulted parameter before a required channel and recognizes imported autocomplete shorthand', () => {
      const file = writeCommand(commandsDir, 'search.ts', `
import type { Channel } from 'discord.js'
import { autocomplete } from './suggest'
export default (limit = 5, channel: Channel, query?: string, verbose = false) => {
  describeOption(query, { autocomplete })
  return channel.id
}
`)
      const command = processCommandFile(ctx, file)!
      expect(command.options.map(({ name, type, required, hasAutocomplete }) => [name, type, required, hasAutocomplete])).toEqual([
        ['limit', ApplicationCommandOptionType.Number, false, false],
        ['channel', ApplicationCommandOptionType.Channel, true, false],
        ['query', ApplicationCommandOptionType.String, false, true],
        ['verbose', ApplicationCommandOptionType.Boolean, false, false],
      ])
    })

    it('should parse optional parameters', () => {
      const file = writeCommand(commandsDir, 'say.ts', `
/**
 * @name say
 * @description Say something
 * @param message The message
 * @param loud Whether to shout
 */
export default (message: string, loud?: boolean) => {
  return loud ? message.toUpperCase() : message
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.required).toBe(true)
      expect(command!.options[1]!.required).toBe(false)
    })

    it('should parse union type as choices', () => {
      const file = writeCommand(commandsDir, 'color.ts', `
/**
 * @name color
 * @description Pick a color
 * @param color The color
 */
export default (color: 'red' | 'green' | 'blue') => {
  return color
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.type).toBe(ApplicationCommandOptionType.String)
      expect(command!.options[0]).toHaveProperty('choices')
      const opt = command!.options[0] as any
      expect(opt.choices).toEqual([
        { name: 'red', value: 'red' },
        { name: 'green', value: 'green' },
        { name: 'blue', value: 'blue' },
      ])
    })

    it('should parse describeCommand macro', () => {
      const file = writeCommand(commandsDir, 'test.ts', `
/**
 * @description Fallback
 */
export default () => {
  describeCommand({ name: 'overridden', description: 'Overridden description', defer: 'private' })
  return 'ok'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.name).toBe('overridden')
      expect(command!.defer).toBe('private')
      expect(command!.description).toBe('Overridden description')
    })

    it('should parse describeOption macro with constraints', () => {
      const file = writeCommand(commandsDir, 'add.ts', `
/**
 * @description Add numbers
 * @param a First number
 * @param b Second number
 */
export default (a: number, b: number) => {
  describeOption(a, { min: -100, max: 100 })
  describeOption(b, { min: 0, max: 50 })
  return a + b
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!).toMatchObject({ name: 'a', min: -100, max: 100 })
      expect(command!.options[1]!).toMatchObject({ name: 'b', min: 0, max: 50 })
    })

    it('should parse describeOption with string constraints', () => {
      const file = writeCommand(commandsDir, 'say.ts', `
/**
 * @description Say something
 * @param msg The message
 */
export default (msg: string) => {
  describeOption(msg, { minLength: 1, maxLength: 200 })
  return msg
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!).toMatchObject({ name: 'msg', minLength: 1, maxLength: 200 })
    })

    it('preserves quoted choice keys through registration and the command reference', () => {
      writeCommand(commandsDir, 'task.ts', `
/** Add a task.
 * @param kind Task type
 */
export default (kind: string) => {
  describeOption(kind, { choices: [
    { "name": "Recruit", "value": "recruit", "name_localizations": { "zh-CN": "自动公招" } },
    { name: "Collect", value: "collect" },
  ] })
  return kind
}
`)
      collectSlashCommands(ctx)
      const choices = [
        { name: 'Recruit', value: 'recruit', name_localizations: { 'zh-CN': '自动公招' } },
        { name: 'Collect', value: 'collect' },
      ]
      const registered = planRegistrations(ctx.slashCommands, [], []).scopes.get('global')?.[0]?.body
      expect(registered).toMatchObject({ options: [{ choices }] })

      const reference = projectReference(ctx.slashCommands, [], 'public')
      expect(reference.commands[0]?.options[0]?.choices).toEqual(choices.map(({ name, value }) => ({ name, value })))
    })

    it('should detect autocomplete in describeOption', () => {
      const file = writeCommand(commandsDir, 'search.ts', `
/**
 * @description Search
 * @param query The query
 */
export default (query: string) => {
  describeOption(query, {
    autocomplete(value) {
      return [{ name: value, value }]
    },
  })
  return query
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.options[0]!.hasAutocomplete).toBe(true)
    })

    it('should parse defineSlashCommand wrapper', () => {
      const file = writeCommand(commandsDir, 'wrapped.ts', `
/**
 * @description A wrapped command
 */
export default defineSlashCommand(() => {
  return 'wrapped'
})
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeDefined()
      expect(command!.description).toBe('A wrapped command')
    })

    it('should set parents for nested commands', () => {
      const parentFile = writeCommand(commandsDir, 'group.ts', `
/**
 * @name group
 * @description A group command
 */
export default () => {
  return 'group'
}
`)
      const childFile = writeCommand(commandsDir, 'group/sub.ts', `
/**
 * @name sub
 * @description A subcommand
 */
export default () => {
  return 'sub'
}
`)
      const parent = processCommandFile(ctx, parentFile)
      const child = processCommandFile(ctx, childFile)
      expect(parent).toBeDefined()
      expect(child).toBeDefined()
      expect(parent!.parents).toEqual([])
      expect(child!.parents).toHaveLength(1)
      expect((child!.parents as string[])[0]).toBe(parentFile)
    })

    it('should warn on more than 2 levels of nesting', () => {
      fs.mkdirSync(path.join(commandsDir, 'a', 'b', 'c'), { recursive: true })
      const file = writeCommand(commandsDir, 'a/b/c/deep.ts', `
/**
 * @name deep
 * @description Too deep
 */
export default () => {
  return 'deep'
}
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeUndefined()
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Only 2 levels'),
      )
    })

    it('should return undefined for files without command definition', () => {
      const file = writeCommand(commandsDir, 'empty.ts', `
const x = 42
`)
      const command = processCommandFile(ctx, file)
      expect(command).toBeUndefined()
      expect(ctx.logger.warn).toHaveBeenCalled()
    })
  })

  describe('processSubcommands', () => {
    it('should nest subcommands under parent commands', () => {
      const parentFile = path.join(commandsDir, 'parent.ts')
      const childFile = path.join(commandsDir, 'parent', 'child.ts')

      const parent: SlashCommand = {
        name: 'parent',
        description: 'Parent command',
        path: parentFile,
        options: [],
        parents: [],
        subcommands: [],
      }

      const child = {
        name: 'child',
        description: 'Child command',
        path: childFile,
        options: [],
        parents: [parentFile] as [string],
        subcommands: [] as [],
      }

      ctx.slashCommands = [parent, child as any]
      processSubcommands(ctx)

      expect(ctx.slashCommands).toHaveLength(1)
      expect(ctx.slashCommands[0]!.name).toBe('parent')
      expect(ctx.slashCommands[0]!.subcommands).toHaveLength(1)
      expect(ctx.slashCommands[0]!.subcommands[0]!.name).toBe('child')
    })

    it('should nest two levels of subcommands', () => {
      const parentFile = path.join(commandsDir, 'parent.ts')
      const groupFile = path.join(commandsDir, 'parent', 'group.ts')
      const leafFile = path.join(commandsDir, 'parent', 'group', 'leaf.ts')

      const parent: SlashCommand = {
        name: 'parent',
        description: 'Parent',
        path: parentFile,
        options: [],
        parents: [],
        subcommands: [],
      }

      const group = {
        name: 'group',
        description: 'Group',
        path: groupFile,
        options: [],
        parents: [parentFile] as [string],
        subcommands: [],
      }

      const leaf = {
        name: 'leaf',
        description: 'Leaf',
        path: leafFile,
        options: [],
        parents: [parentFile, groupFile] as [string, string],
        subcommands: [] as [],
      }

      ctx.slashCommands = [parent, group as any, leaf as any]
      processSubcommands(ctx)

      expect(ctx.slashCommands).toHaveLength(1)
      expect(ctx.slashCommands[0]!.subcommands).toHaveLength(1)
      expect(ctx.slashCommands[0]!.subcommands[0]!.name).toBe('group')
      expect((ctx.slashCommands[0]!.subcommands[0] as any).subcommands).toHaveLength(1)
      expect((ctx.slashCommands[0]!.subcommands[0] as any).subcommands[0]!.name).toBe('leaf')
    })

    it('should warn about orphaned subcommands', () => {
      const child = {
        name: 'orphan',
        description: 'Orphan',
        path: path.join(commandsDir, 'missing', 'orphan.ts'),
        options: [],
        parents: [path.join(commandsDir, 'missing.ts')] as [string],
        subcommands: [] as [],
      }

      ctx.slashCommands = [child as any]
      processSubcommands(ctx)

      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('not processed'),
      )
      expect(ctx.slashCommands).toHaveLength(0)
    })
  })

  describe('localization', () => {
    it('merges locale files over inline translations field by field', () => {
      writeCommand(commandsDir, 'ping.ts', `
/**
 * Ping the bot.
 * @name.ja ピン
 * @name.fr sonde
 */
export default () => {
  return 'pong'
}
`)
      const localesDir = path.join(tmpDir, 'discord', 'locales')
      fs.mkdirSync(localesDir, { recursive: true })
      fs.writeFileSync(path.join(localesDir, 'ja.json'), JSON.stringify({
        ping: { name: 'ピング', description: 'ボットにピングする' },
      }))
      fs.writeFileSync(path.join(localesDir, 'fr.json'), JSON.stringify({
        ping: { description: 'Ping le bot' },
      }))

      collectSlashCommands(ctx)

      expect(ctx.slashCommands).toHaveLength(1)
      const cmd = ctx.slashCommands[0]!
      expect(cmd.nameLocalizations).toEqual({ ja: 'ピング', fr: 'sonde' })
      expect(cmd.descriptionLocalizations).toEqual({ ja: 'ボットにピングする', fr: 'Ping le bot' })
    })

    it('should apply option localizations from locale files', () => {
      writeCommand(commandsDir, 'greet.ts', `
/**
 * @description Greet someone
 * @param name The person
 */
export default (name: string) => {
  return name
}
`)
      const localesDir = path.join(tmpDir, 'discord', 'locales')
      fs.mkdirSync(localesDir, { recursive: true })
      fs.writeFileSync(path.join(localesDir, 'ja.json'), JSON.stringify({
        greet: {
          description: '挨拶する',
          options: {
            name: { description: '挨拶する人' },
          },
        },
      }))

      collectSlashCommands(ctx)

      const cmd = ctx.slashCommands.find(c => c.name === 'greet')!
      expect(cmd.descriptionLocalizations).toEqual({ ja: '挨拶する' })
      expect(cmd.options[0]!.descriptionLocalizations).toEqual({ ja: '挨拶する人' })
    })

    it('resolves source keys across scopes, groups, renamed options and typed choices', () => {
      writeCommand(commandsDir, 'deck.ts', `export default () => { describeCommand({ name: 'packs' }) }`)
      writeCommand(commandsDir, 'deck/manage.ts', `export default () => {}`)
      writeCommand(commandsDir, 'deck/manage/open.ts', `
/** Open pack.
 * @name.es-419 abrir
 */
export default (count: number, visible?: boolean) => {
  describeCommand({ descriptionLocalizations: { ja: '開ける' } })
  describeOption(count, { name: 'size', choices: [
    { name: 'One', value: 1, nameLocalizations: { ja: '一', 'es-419': 'Uno' } },
  ] })
  describeOption(visible, { nameLocalizations: { ja: '公開' } })
}
`)
      writeCommand(commandsDir, 'guild-deck.ts', `/** @guild 111 */
export default () => { describeCommand({ name: 'packs' }) }`)
      const localeDir = path.join(tmpDir, 'discord/locales')
      const locale = writeCommand(localeDir, 'ja.json', JSON.stringify({
        'commands/deck': { name: 'デッキ' },
        'commands/guild-deck': { name: '山札' },
        'commands/deck/manage': { name: '管理' },
        'commands/deck/manage/open': { options: { size: { description: '数', choices: [{ value: 1, name: '一枚' }] } } },
      }))
      collectSlashCommands(ctx)
      const registrations = planRegistrations(ctx.slashCommands, [], [])
      expect(registrations.scopes.get('111')?.[0]?.body).toMatchObject({ name_localizations: { ja: '山札' } })
      expect(registrations.scopes.get('global')?.[0]?.body).toMatchObject({
        name_localizations: { ja: 'デッキ' },
        options: [{ name_localizations: { ja: '管理' }, options: [{
          name_localizations: { 'es-419': 'abrir' },
          description_localizations: { ja: '開ける' },
          options: [
            { name: 'size', description_localizations: { ja: '数' }, choices: [{ value: 1, name_localizations: { 'ja': '一枚', 'es-419': 'Uno' } }] },
            { name: 'visible', name_localizations: { ja: '公開' } },
          ],
        }] }],
      })
      fs.writeFileSync(locale, JSON.stringify({ packs: { name: 'ガチャ' } }))
      expect(() => collectSlashCommands(ctx)).toThrow(/ambiguous.*commands\/deck.*commands\/guild-deck/)
      fs.unlinkSync(locale)
      collectSlashCommands(ctx)
      const restored = planRegistrations(ctx.slashCommands, [], []).scopes.get('global')?.[0]?.body
      expect(restored).toMatchObject({ options: [{ options: [{ options: [
        { choices: [{ value: 1, name_localizations: { 'ja': '一', 'es-419': 'Uno' } }] },
        {},
      ] }] }] })
    })

    it('validates translated lengths, names, option collisions, locale codes and choice values', () => {
      writeCommand(commandsDir, 'pick.ts', `export default (first: 'one', second: string) => {}`)
      const localeDir = path.join(tmpDir, 'discord/locales')
      const check = (entry: object) => {
        writeCommand(localeDir, 'ja.json', JSON.stringify({ pick: entry }))
        return () => collectSlashCommands(ctx)
      }
      expect(check({ name: 'BAD' })).toThrow(/invalid Discord.*name/)
      expect(check({ description: 'a'.repeat(101) })).toThrow(/1–100/)
      expect(check({ options: { first: { name: 'second' } } })).toThrow(/duplicate option/)
      expect(check({ options: { first: { name: '同じ' }, second: { name: '同じ' } } })).toThrow(/duplicate option/)
      expect(check({ options: { first: { choices: [{ value: 1, name: 'One' }] } } })).toThrow(/existing choice value/)
      writeCommand(commandsDir, 'invalid.ts', `export default () => { describeCommand({ nameLocalizations: { 'en': 'test' } }) }`)
      expect(check({})).toThrow(/unknown Discord locale "en"/)
    })

    it('should warn on invalid locale filenames', () => {
      writeCommand(commandsDir, 'ping.ts', `
/** Ping */
export default () => 'pong'
`)
      const localesDir = path.join(tmpDir, 'discord', 'locales')
      fs.mkdirSync(localesDir, { recursive: true })
      fs.writeFileSync(path.join(localesDir, 'invalid-locale.json'), JSON.stringify({
        ping: { name: 'test' },
      }))

      collectSlashCommands(ctx)

      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Unknown locale'),
      )
    })

    it('should warn on unknown command in locale file', () => {
      writeCommand(commandsDir, 'ping.ts', `
/** Ping */
export default () => 'pong'
`)
      const localesDir = path.join(tmpDir, 'discord', 'locales')
      fs.mkdirSync(localesDir, { recursive: true })
      fs.writeFileSync(path.join(localesDir, 'ja.json'), JSON.stringify({
        nonexistent: { name: 'test' },
      }))

      collectSlashCommands(ctx)

      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('command "nonexistent" not found'),
      )
    })
  })
})
