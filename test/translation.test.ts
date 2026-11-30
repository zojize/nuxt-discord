import { expect, it } from 'vitest'
import { defineDiscordI18n } from '../src/runtime/server/utils/defineDiscordI18n'
import { createDiscordTranslator } from '../src/runtime/translation'

it('resolves an exact catalog, a base language and the configured fallback', () => {
  const bind = createDiscordTranslator(defineDiscordI18n({
    fallbackLocale: 'en',
    messages: {
      'en': { greeting: 'Hi {0}' },
      'es': { greeting: 'Hola {0}' },
      'es-419': { greeting: 'Qué tal, {0}' },
    },
  }))
  expect(bind('es-419').t('greeting', ['Ada'])).toBe('Qué tal, Ada')
  expect(bind('es-ES').t('greeting', ['Ada'])).toBe('Hola Ada')
  expect(bind('fr').t('greeting', ['Ada'])).toBe('Hi Ada')
})

it('uses Vue I18n plurals and named interpolation in each bound catalog', () => {
  const bind = createDiscordTranslator({
    fallbackLocale: 'en',
    messages: { en: { cards: 'one card | {n} cards', hand: '{name} has one card | {name} has {n} cards' } },
  })
  const { t } = bind('en-US')
  expect(t('cards', 1)).toBe('one card')
  expect(t('cards', 4)).toBe('4 cards')
  expect(t('hand', { name: 'Ada' }, 4)).toBe('Ada has 4 cards')
})

it('rejects a default language missing from the supplied catalogs', () => {
  expect(() => createDiscordTranslator({ fallbackLocale: 'en', messages: { de: {} } })).toThrow(/fallbackLocale "en"/)
})
