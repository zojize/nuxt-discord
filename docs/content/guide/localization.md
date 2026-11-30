---
title: Localization
---

# Localization

| Discord language | Command the user sees | Bot reply |
| --- | --- | --- |
| English (US) | `/greet person:Ada` | Hello, Ada! |
| 日本語 | `/あいさつ 相手:Ada` | Adaさん、こんにちは！ |

Discord translates the command picker. The handler receives the original option name and value and chooses the language of its reply. Command labels can be translated independently of replies. [Discord command localization](https://docs.discord.com/developers/interactions/application-commands#localization)

## Translate a slash command

Define the default text in the command file.

```ts
// discord/commands/greet.ts
/**
 * Greet someone.
 * @param person The person to greet.
 */
export default (person: string) => {
  const { t } = useDiscordI18n()
  return t('greeting', { name: person })
}
```

Put Japanese picker text in `discord/locales/ja.json`. The command key is the source path relative to `discord/` without its extension. If you configure `discord.dir`, paths are relative to that directory.

```json
{
  "commands/greet": {
    "name": "あいさつ",
    "description": "指定した相手にあいさつします。",
    "options": {
      "person": { "name": "相手", "description": "あいさつする相手" }
    }
  }
}
```

Use source paths for root commands, subcommands and subcommand groups. For example, `commands/channel/members/count` translates the leaf of `/channel members count`. Translate each parent in its own entry. A unique root command also accepts its default registered name as a short key. Use the source path if multiple files register the same name.

## Discord localization support

| Field | How to translate it |
| --- | --- |
| Slash command, subcommand and group names and descriptions | Set `name` and `description` in a locale file or their localization maps in `describeCommand`. |
| Option names and descriptions | Set `options.<canonical name>` in the command’s locale entry or use `describeOption`. Includes nested options and every supported option type. |
| Fixed choices | Translate the label of each choice by its original string or number value. |
| Autocomplete suggestions | Search the labels shown in the user’s language, then return the matching labels with canonical values. |
| User and message context menu names | Use a source key such as `"context-menus/bookmark": { "name": "ブックマーク" }` or pass `nameLocalizations` in the menu definition’s options. |
| Replies, buttons, modals and embeds | Use `t()` for text you send in an interaction. |

Use [Discord locale codes](https://docs.discord.com/developers/reference#locales) for registration, including regional codes such as `es-419`. Translations can be partial. Discord resolves each field independently using its regional fallbacks and then the field’s default text. The reference and tester use the same rules. A translated option name must be distinct from other options’ default names and their names in that language.

## Inline translations and choices

In TypeScript, use `nameLocalizations` and `descriptionLocalizations`. The existing `@name.ja` and `@description.ja` JSDoc tags also work. A locale file wins for a field supplied in both places. During development, a saved locale file updates the registry and reference. For production, rebuild the app and sync the commands to Discord.

```ts
export default (style: 'formal' | 'casual') => {
  describeOption(style, {
    description: 'Greeting style',
    nameLocalizations: { ja: 'スタイル' },
    choices: [
      { name: 'Formal', value: 'formal', nameLocalizations: { ja: '丁寧' } },
      { name: 'Casual', value: 'casual', nameLocalizations: { ja: 'カジュアル' } },
    ],
  })
  return style
}
```

In a locale JSON file the same labels are `"choices": [{ "value": "formal", "name": "丁寧" }, { "value": "casual", "name": "カジュアル" }]` inside the option entry. Preserve a numeric choice’s JSON number type. The `name_localizations` spelling on existing fixed choices remains supported.

An autocomplete callback receives the text as typed and the Discord interaction. It can use `useDiscordI18n()` to match translated names, or return discord.js choices with `nameLocalizations`. Keep the returned `value` stable so the command receives the same identifier in every language. [Autocomplete](/guide/options#autocomplete)

## Use Vue I18n in a command

For catalog-backed replies, add `vue-i18n@^11` to your bot’s dependencies. Define `discord/i18n.ts`. You can import the same message files used by `@nuxtjs/i18n` on your Nuxt pages.

```ts
// discord/i18n.ts
import en from '../i18n/locales/en.json'
import ja from '../i18n/locales/ja.json'

export default defineDiscordI18n({
  fallbackLocale: 'en',
  messages: { en, ja },
})
```

`i18n/locales/en.json`

```json
{ "greeting": "Hello, {name}!" }
```

`i18n/locales/ja.json`

```json
{ "greeting": "{name}さん、こんにちは！" }
```

Use `const { t } = useDiscordI18n()` inside a slash command, context menu or autocomplete callback. Each invocation keeps its own language across awaits. For a server announcement, use `useDiscordI18n({ audience: 'guild' })`. A direct message uses the user’s language. Reply catalogs resolve by exact locale, base language, then `fallbackLocale`. For example, a user with `es-419` can receive replies from a shared `es` catalog.

Nuxt pages can continue using `useI18n()` in Vue setup and HTTP handlers can use Nuxt i18n’s `useTranslation(event)`. Discord gateway handlers run outside those contexts. In `nuxt-discord@0.2.1`, use `createI18n({ legacy: false, locale: 'en', fallbackLocale: 'en', messages: { en, ja } }).global.t` with an explicit locale per call to translate replies. [Vue I18n Composition API](https://vue-i18n.intlify.dev/guide/advanced/composition) and [Nuxt server translations](https://i18n.nuxtjs.org/docs/composables/use-translation)

## Preview a language

On the admin **Commands** page, **Command language** sets the simulated user's Discord locale, including command labels, autocomplete, and replies. Open a command with its play icon and enter the argument in that language.

Open `/commands?locale=ja` for a localized reference. **Admin sign-in** carries that language into the tester. A custom page can pass a reactive locale to `useDiscordCommandReference({ locale })`. Use `displayName` and `displayDescription` for the text the reader sees. Use `name` and choice `value` for stable links and command calls. [Build a custom command reference](/guide/command-reference#build-a-custom-page)
