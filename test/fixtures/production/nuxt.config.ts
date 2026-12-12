import process from 'node:process'

const hosted = process.env.FIXTURE_HOSTED_DASHBOARD === '1'
const privateLink = process.env.FIXTURE_PRIVATE_LINK === '1'
export default defineNuxtConfig({
  modules: [['nuxt-discord', {
    dashboard: hosted,
    reference: { access: 'public', page: hosted, ...privateLink && { dashboardOrigin: 'http://localhost:3435' } },
  }]],
  ui: { fonts: false },
  nitro: { prerender: { routes: hosted ? ['/discord', '/discord/slash-commands', '/api/discord/catalog'] : ['/build-check'] } },
})
