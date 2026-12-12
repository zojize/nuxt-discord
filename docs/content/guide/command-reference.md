---
title: Command reference
---

# Command reference

Give readers a guide to your bot’s slash commands and context menus at `/commands`. The reference shows command descriptions, subcommands, argument types, choices, limits and autocomplete. It runs in the built Nuxt Node server. [Example bot reference](/example-bot)

The `discord.reference` option is available in `0.2.0` and later. [Release notes](https://github.com/zojize/nuxt-discord/releases/tag/v0.2.0)

```ts
export default defineNuxtConfig({
  modules: ['nuxt-discord'],
  discord: {
    reference: { access: 'public' },
  },
})
```

If a separate Node deployment only serves the reference, set `discord.autoStart: false` in that build. Public and Discord-account-only references can run there without a bot token. The always-on bot can continue running on its own server.

## Link to the dashboard

**Admin sign-in** opens the dashboard’s **Slash Commands** page in the selected command language. The dashboard verifies [operator permissions](/dashboard#dashboard-permissions) on the server.

| Dashboard location | Default link behavior |
| --- | --- |
| Hosted by this Nuxt app | Links to `/discord/slash-commands` |
| Separate HTTPS site | Links to the configured `dashboardOrigin` |
| Explicit loopback address such as `http://localhost:3435` | Hidden |
| Reference-only build with no destination | Hidden |

Set `showAdminLink: false` to hide the link for any deployment. To link to a private SSH tunnel, opt in explicitly on the reference build. The tunnel must be connected on the administrator’s device.

```ts
export default defineNuxtConfig({
  discord: {
    autoStart: false,
    reference: {
      access: 'public',
      dashboardOrigin: 'http://localhost:3435',
      showAdminLink: true,
    },
  },
})
```

Use the browser-facing HTTPS or HTTP loopback origin without a trailing slash. Register the dashboard callback on that origin (`http://localhost:3435/__discord-auth/callback` in this example). Rebuild the reference when you change the destination or visibility. When upgrading from `0.2.1`, add `showAdminLink: true` to retain a link to a loopback address.

## Choose who can read it

| `discord.reference` | Readers |
| --- | --- |
| `false` (default) | The module serves no reference. |
| `{ access: 'public' }` | Anyone with the URL |
| `{ access: 'authenticated' }` | Anyone signed in with a Discord account |
| `{ access: 'members' }` | Signed-in members of a server shared with the connected bot |
| `{ access: 'members', guilds: ['123456789012345678'] }` | Signed-in members of at least one listed server where the bot is installed |
| `{ access: 'private' }` | The bot owner and accepted application team members, including read-only members |

Rebuild after changing the audience. The same access policy applies to the reference page and its JSON endpoint. Broader audiences see global commands and menus. Guild-scoped commands, age restrictions, default member permissions, owner or role middleware, and custom runtime middleware exclude an entry and its subcommands. The private reference also includes these entries. Descriptions, option names and choices are reader-facing content.

The server checks current guild membership with Discord on each request. For shared-server discovery, sign-in requests the `identify` and `guilds` scopes. It keeps the IDs shared with the connected bot for this session. Sign in again after joining a new server. Supplying guild IDs uses `identify` alone and works without a connected gateway. These checks use individual guild members and require no privileged Discord intent. [Discord guild member endpoint](https://docs.discord.com/developers/resources/guild#get-guild-member)

## Configure Discord sign-in

Authenticated modes use `DISCORD_CLIENT_ID` and `DISCORD_REFERENCE_ORIGIN`. Set the origin to the browser-facing HTTPS origin, or an HTTP loopback origin for a private tunnel. It defaults to `DISCORD_DASHBOARD_ORIGIN` when both use the same origin. Private and member access also require the server’s `DISCORD_TOKEN`.

In the Discord Developer Portal, register the matching URL under **OAuth2** → **Redirects**. The reference uses S256 PKCE and can also authenticate the server using `DISCORD_CLIENT_SECRET`. **Public Client** may stay disabled. [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2#oauth2-urls)

| Browser origin | Redirect to register |
| --- | --- |
| `https://commands.example.com` | `https://commands.example.com/__discord-reference/callback` |
| `http://127.0.0.1:3434` | `http://127.0.0.1:3434/__discord-reference/callback` |

For a private deployment, bind Nitro to loopback and open an SSH tunnel. This example assumes Nitro listens on port 3000.

```sh
ssh -N -L 127.0.0.1:3434:127.0.0.1:3000 user@server
```

Open `http://127.0.0.1:3434/commands`. The reference and the [administrative dashboard](/dashboard) have separate sign-in sessions and callback URLs.

To publish the reference on a bot that also hosts a private dashboard, forward just the reference paths from your public origin to the loopback server. Preserve the browser-facing Host header. A Caddy configuration can use an exact path matcher.

```caddyfile
commands.example.com {
    @reference path /commands /api/discord/reference /__discord-reference/login /__discord-reference/callback /__discord-reference/logout
    handle @reference {
        reverse_proxy 127.0.0.1:3000
    }
    respond 404
}
```

Public access needs only the first two paths. Set `DISCORD_DASHBOARD_ORIGIN` to the administrator’s tunnel origin. With `reference.showAdminLink: false`, administrators can bookmark the tunnel URL and open it directly.

## Build a custom page

Set `discord.reference` to `{ access: 'public', page: false }` to serve the JSON API with your own page. You can choose any supported audience. The `useDiscordCommandReference()` composable returns Nuxt’s typed `useFetch` result. `DiscordCommandReference` is an auto-imported Vue component that accepts the response as its `catalog` prop.

```vue
<script setup lang="ts">
const { data, error } = await useDiscordCommandReference()
const login = `/__discord-reference/login?returnTo=${encodeURIComponent(useRoute().path)}`
</script>

<template>
  <DiscordCommandReference v-if="data" :catalog="data" />
  <a v-else-if="error?.statusCode === 401" :href="login">Sign in with Discord</a>
  <p v-else-if="error">
    The command reference is unavailable.
  </p>
</template>
```

For your own renderer, fetch `GET /api/discord/reference` or render the composable’s `data`. The response type `DiscordCommandReference` is exported from `nuxt-discord`. It contains `commands` with full space-separated names and options, and `menus` with names and target types. Use the component’s default slot for introductory content or its `#command-footer="{ command }"` slot for a link beneath each command. The `title` prop changes its heading.

The reference uses the bot’s default text unless a reader chooses a language. Open `/commands?locale=ja` or request `GET /api/discord/reference?locale=ja` for Japanese. The API lists the `availableLocales` on entries that reader can see. Pass a ref or getter to `useDiscordCommandReference({ locale })` to change languages reactively. A localized response adds `displayName` and `displayDescription` to commands and options, and `displayName` to menus and choices. Keep using canonical names for anchors and choice values for execution. [Localization guide](/guide/localization#preview-a-language)

For protected readers, a `401` response means sign-in is required. A `403` means the signed-in account does not qualify. Link to `/__discord-reference/login?returnTo=/help/commands` to return to your custom page after sign-in. A POST form to `/__discord-reference/logout?returnTo=/help/commands` signs out. Without a return path, an API-only reference returns to `/`. Use a local page path for `returnTo`. Keep custom protected pages out of prerendering and shared caches. A hosted dashboard continues to protect custom application pages with its own access policy.
