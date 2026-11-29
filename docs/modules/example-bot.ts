import type { SlashCommand, SlashCommandSubcommand, SlashCommandSubcommandGroup } from '../../src/types'
import type { CommandSourceContext } from '../../src/utils/collect'
import { spawnSync } from 'node:child_process'
import { relative, resolve } from 'node:path'
import { addTemplate, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import collectSlashCommands from '../../src/utils/collect'
import collectContextMenus from '../../src/utils/collectContextMenus'
import { projectReference } from '../../src/utils/reference'

type Command = SlashCommand | SlashCommandSubcommand | SlashCommandSubcommandGroup

export default defineNuxtModule({
  setup(_, nuxt) {
    const root = resolve(nuxt.options.rootDir, '../playground')
    const directory = 'discord'
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim() || 'main'
    nuxt.options.watch.push(resolve(root, directory))
    addTemplate({
      filename: 'example-bot.json',
      write: true,
      getContents() {
        const ctx: CommandSourceContext = {
          options: { dir: directory },
          resolve: { root: createResolver(root).resolve },
          logger: useLogger('example-bot'),
          slashCommands: [],
          contextMenus: [],
        }
        collectSlashCommands(ctx)
        collectContextMenus(ctx)

        const sources = new Map<string, Command>()
        function collectSources(commands: Command[], prefix = '') {
          for (const command of commands) {
            const name = prefix + command.name
            if (command.subcommands.length)
              collectSources(command.subcommands, `${name} `)
            else
              sources.set(name, command)
          }
        }
        collectSources(ctx.slashCommands)
        const reference = projectReference(ctx.slashCommands, ctx.contextMenus, 'public')
        return JSON.stringify({
          ...reference,
          revision,
          commands: reference.commands.map((command) => {
            const source = sources.get(command.name)!
            return {
              ...command,
              source: relative(root, source.path).split('\\').join('/'),
              options: command.options.map((option, i) => ({ ...option, typeName: option.type, type: source.options[i]!.type })),
            }
          }),
        })
      },
    })
  },
})
