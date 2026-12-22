import type { NuxtDiscordContext } from '../types'

export function prepareRuntimeConfig(ctx: NuxtDiscordContext) {
  ctx.nuxt.hook('nitro:config', (config) => {
    config.runtimeConfig ??= {}
    config.runtimeConfig.discord ??= {}
    config.runtimeConfig.discord.client = ctx.options.client
    config.runtimeConfig.discord.autoStart = ctx.options.autoStart
    config.runtimeConfig.discord.gatewayTimeout = ctx.options.gatewayTimeout ?? 0
    config.runtimeConfig.discord.sync = ctx.options.watch.sync ?? false
    config.runtimeConfig.discord.guilds = ctx.options.guilds ?? []
    config.runtimeConfig.discord.dir = ctx.resolve.root(ctx.options.dir)
    config.runtimeConfig.discord.buildDir = ctx.nuxt.options.buildDir
    config.runtimeConfig.discord.rootDir = ctx.nuxt.options.rootDir
    config.runtimeConfig.discord.interactionTimeout = ctx.options.interactionTimeout
  })
}
