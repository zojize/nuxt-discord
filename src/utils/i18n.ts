import type { NuxtDiscordContext } from '../types'
import { existsSync } from 'node:fs'
import { addImports, addServerTemplate, addTypeTemplate } from '@nuxt/kit'

export function prepareDiscordI18n(ctx: NuxtDiscordContext) {
  const file = ctx.resolve.root(ctx.options.dir, 'i18n.ts')
  ctx.nuxt.options.watch.push(file)
  addImports({ name: 'defineDiscordI18n', from: ctx.resolve.module('runtime/server/utils/defineDiscordI18n') })
  addServerTemplate({
    filename: 'discord/i18n',
    getContents: () => existsSync(file)
      ? [
          `import config from ${JSON.stringify(file)}`,
          `import { createDiscordTranslator } from ${JSON.stringify(ctx.resolve.module('runtime/translation'))}`,
          'export default createDiscordTranslator(config)',
        ].join('\n')
      : 'export default undefined',
  })
  addTypeTemplate({
    filename: 'discord/i18n.d.ts',
    getContents: () => `declare module 'discord/i18n' {
  const bindLocale: undefined | ((locale: string) => import('nuxt-discord').DiscordTranslator)
  export default bindLocale
}`,
  }, { nuxt: true, nitro: true })
}
