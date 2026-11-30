import type { Locale, LocalizationMap } from 'discord.js'

export type DiscordLocale = `${Locale}`

// This module also runs in browsers that have no Discord gateway client.
export const discordLocales = [
  'bg',
  'cs',
  'da',
  'de',
  'el',
  'en-GB',
  'en-US',
  'es-419',
  'es-ES',
  'fi',
  'fr',
  'hi',
  'hr',
  'hu',
  'id',
  'it',
  'ja',
  'ko',
  'lt',
  'nl',
  'no',
  'pl',
  'pt-BR',
  'ro',
  'ru',
  'sv-SE',
  'th',
  'tr',
  'uk',
  'vi',
  'zh-CN',
  'zh-TW',
] as const satisfies readonly DiscordLocale[]

const localeCodes: ReadonlySet<string> = new Set(discordLocales)

export function isDiscordLocale(value: unknown): value is Locale {
  return typeof value === 'string' && localeCodes.has(value)
}

export function discordLocaleName(locale: DiscordLocale) {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale
}

const regionalFallbacks: Partial<Record<DiscordLocale, DiscordLocale>> = {
  'en-US': 'en-GB',
  'en-GB': 'en-US',
  'es-419': 'es-ES',
}

export function resolveDiscordLabel(defaultText: string, map: LocalizationMap | null | undefined, locale?: DiscordLocale): string {
  if (!locale || !map)
    return defaultText
  // Discord drops translations equal to the canonical text during registration.
  const exact = map[locale]
  if (exact && exact !== defaultText)
    return exact
  const fallback = regionalFallbacks[locale]
  return (fallback && map[fallback]) ?? defaultText
}
