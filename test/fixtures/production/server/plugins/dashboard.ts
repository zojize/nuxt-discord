import process from 'node:process'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('discord:dashboard:authorize', async ({ userId, setAccess }) => {
    if (process.env.FIXTURE_CUSTOM_ACCESS === '1' && userId === '100000000000000004') {
      await Promise.resolve()
      setAccess('read')
    }
  })
  nitro.hooks.hook('discord:dashboard:audit', (entry) => {
    process.stdout.write(`fixture audit ${JSON.stringify(entry)}\n`)
  })
})
