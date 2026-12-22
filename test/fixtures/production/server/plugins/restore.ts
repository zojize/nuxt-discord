import process from 'node:process'

export default defineNitroPlugin((nitro) => {
  if (process.env.TEST_GATEWAY !== 'restored')
    return
  nitro.hooks.hook('discord:client:ready', async (client) => {
    // An empty registry only checks Discord for previously managed scopes.
    await client.diffRemoteSlashCommands([])
    const reply = await useStorage('data').getItem<string>('reply')
    process.stdout.write(`fixture restored ${reply}\n`)
  })
})
