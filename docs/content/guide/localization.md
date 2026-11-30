---
title: Localization
---

# Localization

Discord shows each user the slash command names and descriptions for their selected language. Your handler still receives the original option names and values. Discord resolves each field separately, using a regional fallback where available and then the default text defined in your command. [Discord’s locale fallbacks](https://docs.discord.com/developers/interactions/application-commands#locale-fallbacks)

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
export default (person: string) => `Hello, ${person}!`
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

A command entry also accepts `name` and `description`. When a file and a JSDoc tag supply the same field for the same locale, the JSON value wins. JSON keys address root commands and their direct options. Use inline tags on a nested command for its name and description. For nested options and context menu names, Discord displays the default text.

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

For dynamic suggestions, read `interaction.locale` from the second argument of the autocomplete callback. Return a translated `name` alongside the original `value`. [Autocomplete](/guide/options#autocomplete)

## Reply in the user's language

Command registration translates the picker. Choose reply text in your handler using `useInteraction()?.locale`. Use `guildLocale` when formatting a message for the server as a whole. Context menu handlers receive the interaction as their first argument.

```ts
/** Greet someone in their preferred language. */
export default (person: string) => {
  const locale = useInteraction()?.locale
  return locale === 'ja' ? `${person}さん、こんにちは！` : `Hello, ${person}!`
}
```

The dashboard tester simulates an `en-US` user. To verify another language, change your Discord language, open the command picker, and run the command.

## Localize a web reference

The generated Commands page and dashboard use the bot’s default command text and English interface labels. The reference API returns default names, descriptions, and choice labels for the commands the reader can see. For a multilingual site, render this catalog on a custom Nuxt page and look up translations in your own message catalog by full command name, option name, and choice value. Fall back to the reference text for missing translations. [Build a custom command reference](/guide/command-reference#build-a-custom-page)
