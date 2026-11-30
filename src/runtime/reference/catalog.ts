import { getCatalog, policy } from 'discord/reference'
import { createError, defineEventHandler } from 'h3'
import { authorizeReference } from './access'
import { referenceLocale } from './requestLocale'

export default defineEventHandler(async (event) => {
  if (event.path.split('?')[0] !== '/api/discord/reference')
    throw createError({ statusCode: 404 })
  await authorizeReference(event, policy)
  return getCatalog(referenceLocale(event))
})
