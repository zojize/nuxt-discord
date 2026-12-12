export default defineEventHandler(event => auditDiscordSettings(event, async () => {
  const { label } = await readBody<{ label: string }>(event)
  if (!label)
    throw createError({ statusCode: 400 })
  await useStorage('data').setItem('label', label)
  return { saved: true }
}))
