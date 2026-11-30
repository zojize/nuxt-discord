import type { DiscordI18nConfig } from './server/utils/defineDiscordI18n'
import { createI18n } from 'vue-i18n'

export interface DiscordTranslator {
  /** Language of the catalog chosen for this interaction. */
  locale: string
  t: (key: string, values?: Record<string, unknown> | unknown[] | number, plural?: number) => string
}

/** Imported only when the application supplies reply catalogs. */
export function createDiscordTranslator(config: DiscordI18nConfig): (requested: string) => DiscordTranslator {
  if (!Object.hasOwn(config.messages, config.fallbackLocale))
    throw new Error(`Discord i18n fallbackLocale "${config.fallbackLocale}" has no message catalog.`)
  const composer = createI18n({
    legacy: false,
    locale: config.fallbackLocale,
    fallbackLocale: config.fallbackLocale,
    messages: config.messages,
  }).global
  const locales = new Map(Object.keys(config.messages).map(locale => [locale.toLowerCase(), locale]))
  return (requested) => {
    const tag = requested.toLowerCase()
    const locale = locales.get(tag) ?? locales.get(tag.split('-')[0]!) ?? config.fallbackLocale
    return {
      locale,
      t(key, values, plural) {
        if (typeof values === 'number')
          return composer.t(key, {}, { locale, plural: values })
        const options = { locale, plural }
        if (Array.isArray(values))
          return composer.t(key, values, options)
        return composer.t(key, values ?? {}, options)
      },
    }
  }
}
