---
title: Localization
---

# Localization

The same greeting command can look like this for two Discord users.

| Discord language | Command the user sees | Bot reply |
| --- | --- | --- |
| English (US) | `/greet person:Ada` | Hello, Ada! |
| 日本語 | `/あいさつ 相手:Ada` | Adaさん、こんにちは！ |

Discord picks the command and option labels. Your handler receives the canonical option name `person` and the value `Ada`, then chooses the reply language.

## Discord localization support

| Discord field | How to translate it in nuxt-discord |
| --- | --- |
| Slash command, subcommand and group names and descriptions | Add JSDoc locale tags to each command file. Root commands also accept locale files. |
| Option names and descriptions | Use a locale file for direct options on root commands. Nested option translations are unsupported. |
| Fixed choice labels | Supply `name_localizations` on each choice. The handler receives the original value. |
| Autocomplete results | Return localized labels from the callback, or supply a `nameLocalizations` map on each result. |
| User and message context menu names | Discord supports translated names. nuxt-discord registers the default name only. |
| Replies, buttons and embeds | Translate the text you send using the interaction’s user or guild locale. |

Discord resolves each registered field separately, with a regional fallback where available and then the default text. Other Discord features, such as Linked Roles metadata, have separate localization APIs. [Discord command localization](https://docs.discord.com/developers/interactions/application-commands#localization) and [Linked Roles metadata](https://docs.discord.com/developers/resources/application-role-connection-metadata#application-role-connection-metadata-object)

## Translate a slash command

Add `@name.<locale>` and `@description.<locale>` to the JSDoc on the default export. This works on root commands, subcommands, and subcommand groups.

```ts
// discord/commands/greet.ts
/**
 * Greet someone.
 * @name.ja あいさつ
 * @description.ja 指定した相手にあいさつします。
 * @param person The person to greet.
 */
export default (person: string) => {
  return useInteraction()?.locale === 'ja' ? `${person}さん、こんにちは！` : `Hello, ${person}!`
}
```

## Translate options with a locale file

Create one JSON file per language under `discord/locales/`. If you configure `discord.dir`, place `locales/` inside that directory. Key the file by the root command’s default name and each option’s default name, including names set with `describeCommand` or `describeOption`.

For example, `discord/locales/ja.json` can supply the option text for the command above.

```json
{
  "greet": {
    "options": {
      "person": {
        "name": "相手",
        "description": "あいさつする相手"
      }
    }
  }
}
```

A command entry also accepts `name` and `description`. When a file and a JSDoc tag supply the same field for the same locale, the JSON value wins. If several command files register the same name in different servers, the locale file applies to the first matching command. Use inline tags on each file for independent command names and descriptions.

Use Discord’s exact locale codes, such as `ja` or `zh-CN`. For Latin American Spanish, use `es-419.json`. The inline tag syntax accepts a two-letter language with an optional two-letter region. Restart the dev server after editing only a locale file. For production, rebuild and sync the commands to Discord. [Discord locale codes](https://docs.discord.com/developers/reference#locales)

## Choice labels

For a fixed choice, keep its value stable and translate the label. Put an inline `name_localizations` object on the choice in `describeOption`. If you use version 0.2.1, write choice property names and locale keys as unquoted identifiers, such as `ja` or `fr`. That version skips quoted keys in fixed choices.

```ts
/** Choose a greeting style. */
export default (style: string) => {
  describeOption(style, {
    description: 'Greeting style',
    choices: [
      { name: 'Formal', value: 'formal', name_localizations: { ja: '丁寧' } },
      { name: 'Casual', value: 'casual', name_localizations: { ja: 'カジュアル' } },
    ],
  })
  return style
}
```

For dynamic suggestions, return the discord.js choice shape from the autocomplete callback. For example, `{ name: 'Formal', nameLocalizations: { ja: '丁寧' }, value: 'formal' }` gives Discord both labels. You can also read `interaction.locale` from the callback’s second argument to filter by the user’s translated search text and return a translated `name` directly. [Autocomplete](/guide/options#autocomplete) and [discord.js choice fields](https://discord.js.org/docs/packages/discord.js/main/ApplicationCommandOptionChoiceData:Interface)

## Reply in the user's language

The greeting above uses `useInteraction()?.locale` for a personal reply. Use `guildLocale` for a server announcement and choose a fallback in direct messages. Context menu handlers receive the interaction as their first argument. [Discord interaction locales](https://docs.discord.com/developers/interactions/receiving-and-responding#interaction-object)

The dashboard tester simulates an `en-US` user and displays each choice’s default `name`. In version 0.2.1 the tester leaves the locale unset. To verify another language and Discord’s translated choice labels, select that language in Discord and try the command.

## Use Vue I18n in a command

`useI18n().t` reads the current Vue component’s setup context. Nuxt i18n’s server helper, `await useTranslation(event)`, requires an H3 request. Discord gateway handlers run in Nitro when an interaction arrives and have neither context. They can use Vue I18n’s `t()` with the same message files as your Nuxt pages. [Vue I18n Composition API](https://vue-i18n.intlify.dev/guide/advanced/composition) and [Nuxt server translations](https://i18n.nuxtjs.org/docs/composables/use-translation)

Add `vue-i18n` as a direct dependency if you want catalog-backed replies. In an app using `@nuxtjs/i18n`, use the same compatible Vue I18n version and import your existing catalogs. For example, the default Nuxt i18n directory can contain these two JSON files. [Nuxt i18n locale files](https://i18n.nuxtjs.org/docs/guide/lazy-load-translations)

`i18n/locales/en.json`

```json
{ "greeting": "Hello, {name}!" }
```

`i18n/locales/ja.json`

```json
{ "greeting": "{name}さん、こんにちは！" }
```

Create a server-side composer once.

```ts
// server/utils/bot-i18n.ts
import { createI18n } from 'vue-i18n'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'

export const { t } = createI18n({
  legacy: false,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en, ja },
}).global
```

Import `t` in the command file. Passing the locale on each call lets simultaneous commands reply in different languages.

```ts
// discord/commands/greet.ts
import { t } from '../../server/utils/bot-i18n'

/**
 * Greet someone.
 * @name.ja あいさつ
 * @description.ja 指定した相手にあいさつします。
 * @param person The person to greet.
 */
export default (person: string) => {
  const locale = useInteraction()?.locale === 'ja' ? 'ja' : 'en'
  return t('greeting', { name: person }, { locale })
}
```

## Localize a web reference

The generated Commands page and dashboard use the bot’s default command text and English interface labels. The reference API returns default names, descriptions, and choice labels for the commands the reader can see. For a multilingual site, render this catalog on a custom Nuxt page and look up translations in your own message catalog by full command name, option name, and choice value. Fall back to the reference text for missing translations. [Build a custom command reference](/guide/command-reference#build-a-custom-page)
