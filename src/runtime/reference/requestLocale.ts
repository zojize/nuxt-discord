import type { H3Event } from 'h3'
import { createError, getQuery } from 'h3'
import { isDiscordLocale } from '../localization'

export function referenceLocale(event: H3Event) {
  const { locale } = getQuery(event)
  if (locale === undefined)
    return undefined
  if (!isDiscordLocale(locale))
    throw createError({ statusCode: 400, statusMessage: 'Unknown Discord locale.' })
  return locale
}
