import process from 'node:process'

const monitorBot = process.env.DISCORD_BUILD_HEALTH === '1'

export default defineNuxtConfig({
  modules: ['../src/module'],
  devtools: { enabled: true },
  devServer: { port: 3434 },
  routeRules: {
    '/': {
      redirect: '/discord/slash-commands',
    },
  },
  discord: {
    dashboard: process.env.DISCORD_BUILD_DASHBOARD === '1',
    health: monitorBot,
    gatewayTimeout: monitorBot ? 120_000 : 0,
    autoStart: true,
    client: {
      intents: ['Guilds', 'GuildMessages'],
    },
    watch: {
      sync: false,
    },
  },
})
