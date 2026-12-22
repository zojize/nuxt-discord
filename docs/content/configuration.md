---
title: Configuration
---

# Configuration

All options are set under the `discord` key in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['nuxt-discord'],
  discord: {
    client: {
      intents: ['Guilds', 'GuildMessages'],
      deferOnPromise: true,
    },
    dir: 'discord',
    autoStart: true,
    guilds: [],
    watch: {
      enabled: true,
      port: 5720,
      showURL: false,
      sync: {
        debounce: 1000,
      },
    },
  },
})
```

## Options

### `client`

Options passed to the Discord.js `Client` constructor.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `intents` | `GatewayIntentBits[]` | `['Guilds']` | Gateway intents for the bot |
| `deferOnPromise` | `boolean` | `true` | Automatically acknowledge slow slash commands before the response deadline |

Use the `discord:client:config` runtime hook for dynamic configuration like presence and activity.

### `dir`

- **Type:** `string`
- **Default:** `'discord'`

Directory containing command files and locales, relative to project root.

### `autoStart`

- **Type:** `boolean`
- **Default:** `true`

Whether to automatically connect the bot on server startup. Set to `false` if you want to start the bot manually via hooks.

### `health`

Set `health: true` before building to enable `GET` and `HEAD` on `/__discord-health/live` and `/__discord-health/ready`. Both routes are **unauthenticated**, even with a private dashboard. They return only an `ok` flag. The default is `false`. [Check a deployment](/installation#check-a-deployment)

### `gatewayTimeout`

An auto-started production bot exits with code 1 if startup or a continuous gateway outage lasts this many milliseconds. The default is `0`, which lets Discord.js keep trying to reconnect. The timeout starts with the first interruption and clears once all affected shards are back. It does not apply in development or with `autoStart: false`.

Use a whole number from `0` to `2147483647`. You can override it at launch with `NUXT_DISCORD_GATEWAY_TIMEOUT`. Enable it only with a supervisor that backs off between restarts. [Gateway recovery](/installation#gateway-recovery)

### `dashboard`

Set this boolean to `true` before building to include the Discord-authenticated dashboard in the production Node server. It defaults to `false`. The development dashboard is available at `/discord`. [Dashboard hosting and OAuth setup](/dashboard#hosting-a-private-dashboard)

### `reference`

Set the audience for the generated command guide and read-only metadata API. The default is `false`. Choose `public`, `authenticated`, `members` or `private` as the `access` property. Set `page: false` to supply your own page. Set `showAdminLink: false` to hide the sign-in link independently of dashboard access. For a separately hosted dashboard, supply `dashboardOrigin`. Loopback destinations require `showAdminLink: true`. [Command reference configuration](/guide/command-reference#link-to-the-dashboard)

### `guilds`

- **Type:** `string[]`
- **Default:** `[]`

Guild IDs for registering `@guild`-tagged commands. Can also be set via the `DISCORD_GUILD_ID` environment variable (comma-separated).

### `interactionTimeout`

- **Type:** `number`
- **Default:** Remaining Discord token lifetime (15 minutes minus elapsed time)

Timeout in milliseconds before an interaction's reactive scope is disposed. This cleans up Vue watchers (reactive replies) and button collectors. Set to `0` to disable automatic cleanup.

```ts
discord: {
  interactionTimeout: 5 * 60 * 1000 // 5 minutes
}
```

### `watch`

Command hot reload runs in development. Automatic registration also runs at bot startup, including in production.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Enable hot reload for commands |
| `port` | `number` | `5720` | WebSocket port for HMR |
| `showURL` | `boolean` | `false` | Show HMR server URL in console |
| `sync.debounce` | `number` | `1000` | Milliseconds to debounce before syncing after HMR |

Set `watch.sync` to `false` for manual registration. Sync replaces the command list in each managed scope. [Registering an existing bot](/guide/guild-commands#existing-bots)

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | Running bot, dashboard, private and member references | Bot token from Discord Developer Portal |
| `DISCORD_CLIENT_ID` | Running bot, dashboard and authenticated references | Application ID from Discord Developer Portal |
| `DISCORD_CLIENT_SECRET` | Optional | Server-only OAuth2 client secret for dashboard and reference sign-in. Both flows use S256 PKCE. |
| `DISCORD_GUILD_ID` | No | Comma-separated guild IDs for guild commands |
| `DISCORD_DASHBOARD_ORIGIN` | Hosted dashboard only | Browser-facing origin, for example `https://bot.example.com` |
| `DISCORD_REFERENCE_ORIGIN` | Authenticated command reference | Browser-facing reference origin. Defaults to the dashboard origin. |
| `DISCORD_OWNER_ID` | No | User ID checked by the `ownerOnly` command middleware. Dashboard access follows Discord application ownership and team membership. |
| `NUXT_DISCORD_GATEWAY_TIMEOUT` | No | Milliseconds before an auto-started production bot exits during a continuous outage. Defaults to `0`. |
| `NUXT_DISCORD_AUTO_START` | No | Set to `false` to skip gateway login on startup. |
| `NUXT_DISCORD_SYNC` | No | Set to `false` to skip automatic registration, including when a token is available with auto-start disabled. |
