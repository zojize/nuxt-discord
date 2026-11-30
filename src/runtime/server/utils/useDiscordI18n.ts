import type { DiscordTranslator } from '../../translation'
import bindLocale from 'discord/i18n'
import { currentInvocation } from '../../discordInvocation'

/** Bind a translator to the current Discord user or guild, including after an await. */
export function useDiscordI18n(options: { audience?: 'user' | 'guild' } = {}): DiscordTranslator {
  if (!bindLocale)
    throw new Error('Configure Discord reply translations in your Discord directory’s i18n.ts before using useDiscordI18n().')
  const interaction = currentInvocation()?.interaction
  if (!interaction)
    throw new Error('useDiscordI18n() requires an active Discord interaction.')
  const locale = options.audience === 'guild' ? interaction.guildLocale ?? interaction.locale : interaction.locale
  return bindLocale(locale)
}
