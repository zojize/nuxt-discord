import type { PublicRuntimeConfig, RuntimeConfig } from '@nuxt/schema'
import type { Attachment, Role, User } from 'discord.js'
import type { NitroApp } from 'nitropack/types'
import type { DiscordCommandReference, DiscordHealth, DiscordLocale, DiscordReferenceOptions } from 'nuxt-discord'
import menus from 'discord/contextMenus'
import listeners from 'discord/listeners'
import commands from 'discord/slashCommands'
import { defineDiscordI18n } from 'nuxt-discord/i18n'
import metadata from '#build/discord/slashCommands'

export const messages = defineDiscordI18n({ messages: { en: { hi: 'Hi!' } }, fallbackLocale: 'en' })
// @ts-expect-error The fallback language needs its own catalog.
defineDiscordI18n({ messages: { en: { hi: 'Hi!' } }, fallbackLocale: 'fr' })

export function greeting() {
  const { t } = useDiscordI18n({ audience: 'guild' })
  // @ts-expect-error A translation key is a string.
  t(12)
  return t('hi')
}

export function publicCommandNames(reference: DiscordCommandReference, policy: DiscordReferenceOptions, locale: DiscordLocale = 'es-419') {
  // @ts-expect-error Source paths belong to the administrative catalog.
  void reference.commands[0]?.path
  return { names: reference.commands.map(command => command.name), audience: policy.access, localized: reference.locale === locale }
}

export function checkConsumer(app: NitroApp, config: RuntimeConfig, publicConfig: PublicRuntimeConfig, count: integer) {
  app.hooks.hook('discord:dashboard:authorize', async ({ event, userId, requiredAccess, setAccess }) => {
    if (userId && event.method === 'GET' && requiredAccess === 'read')
      setAccess('read')
    // @ts-expect-error Only dashboard access levels are valid.
    setAccess('owner')
  })
  app.hooks.hook('discord:dashboard:audit', (entry) => {
    // @ts-expect-error Audit records are immutable.
    entry.status = 'ok'
    // @ts-expect-error Audit records must not include command arguments.
    void entry.options
  })
  app.hooks.hook('discord:client:ready', (client) => {
    client.isReady()
    const health: DiscordHealth = client.getHealth()
    health.interactions.lastSuccessAt?.toFixed()
    health.gateway.reconnects.toFixed()
    // @ts-expect-error The health snapshot does not include individual users.
    void health.interactions.userId
    // @ts-expect-error A ready client has no such method.
    client.missingMethod()
  })
  app.hooks.hook('discord:client:error', (error) => {
    if (error.type === 'MissingRequiredOptionError')
      error.option.toUpperCase()
  })
  const guilds: string[] = config.discord.guilds
  const url: string | undefined = publicConfig.discord.wsUrl
  // @ts-expect-error Client metadata should never expose an executable handler.
  metadata[0]?.execute()
  return { guilds, url, count, handler: commands[0]?.execute, menu: menus[0]?.name, event: listeners[0]?.event }
}

export function localizedOptions(pool: 'event' | 'standard', count: integer, visible?: boolean, file?: Attachment, who?: User, role?: Role) {
  describeOption(pool, { choices: [{ value: 'standard', name: 'Standard', nameLocalizations: { ja: '通常' } }, { value: 'event', name: 'Event' }] })
  describeOption(count, { choices: [{ value: 10, name: 'Ten', nameLocalizations: { 'es-419': 'Diez' } }] })
  describeOption(visible, { nameLocalizations: { ja: '公開' } })
  describeOption(file, { descriptionLocalizations: { ja: 'ファイル' } })
  describeOption(who, { nameLocalizations: { ja: 'ユーザー' } })
  describeOption(role, { nameLocalizations: { ja: '役割' } })
  // @ts-expect-error Boolean options have localized names but no fixed choices.
  describeOption(visible, { choices: [{ name: 'True', value: 'true' }] })
}
