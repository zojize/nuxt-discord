type Message = string | { readonly [key: string]: Message } | Message[]
type Catalogs = Record<string, { readonly [key: string]: Message }>

export interface DiscordI18nConfig {
  messages: Catalogs
  fallbackLocale: string
}

/** Configure the reply catalogs in discord/i18n.ts. */
export function defineDiscordI18n<const Messages extends Catalogs>(config: { messages: Messages, fallbackLocale: NoInfer<keyof Messages & string> }) {
  return config
}
