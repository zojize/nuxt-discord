---
title: Web Dashboard
---

# Web Dashboard

Run the Nuxt dev server and open `/discord` to manage your development bot. To share a read-only command guide with bot users, enable the [command reference](/guide/command-reference).

## Hosting a private dashboard

Enable the dashboard before building your Node server. The dashboard and the bot share one process. Use a dedicated app because dashboard sign-in protects the entire Nuxt application, including custom server routes. The [command reference](/guide/command-reference) has its own access policy.

```ts
export default defineNuxtConfig({
  modules: ['nuxt-discord'],
  discord: {
    dashboard: true,
    reference: { access: 'public', showAdminLink: false },
  },
})
```

In this example, readers can open `/commands`. Administrators open `/discord` directly. Set `showAdminLink: true` to offer a sign-in link on the reference. Link visibility only affects navigation. To keep the dashboard off the public network, bind the server to loopback and [forward only the reference routes](/guide/command-reference#configure-discord-sign-in) from the public site.

1. Set `DISCORD_DASHBOARD_ORIGIN` to the address administrators use in their browser. Include any non-default port. Omit paths and the trailing slash.
2. Open your application in the [Discord Developer Portal](https://discord.com/developers/applications). Under **OAuth2** → **Redirects**, register the exact callback URL for that origin and save it.
3. Set `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` in the server environment. To authenticate the server to Discord, also set `DISCORD_CLIENT_SECRET` to the OAuth2 client secret from that application. Keep the secret in the running server’s environment.
4. Start the built server. Open `/discord` on the dashboard origin and choose **Sign in with Discord**.

| Deployment | `DISCORD_DASHBOARD_ORIGIN` | Redirect to register in Discord |
| --- | --- | --- |
| Production HTTPS | `https://bot.example.com` | `https://bot.example.com/__discord-auth/callback` |
| Private SSH tunnel | `http://127.0.0.1:3434` | `http://127.0.0.1:3434/__discord-auth/callback` |

The callback path starts at the root of the dashboard origin. Behind a local HTTPS reverse proxy, bind Nitro to loopback and preserve the browser-facing `Host` header. With an SSH tunnel, use the browser’s local hostname and forwarded port.

Dashboard sign-in requests only `identify`. Both modes use the authorization code flow with S256 PKCE. A configured client secret also authenticates the server at the token endpoint. If Discord rejects it, sign-in fails. With the variable unset, the server uses PKCE alone. Both modes work with **Public Client** disabled. [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2#oauth2-urls)

## Dashboard permissions

| Discord application access | Dashboard permissions |
| --- | --- |
| Personal owner, team owner, accepted team admin or developer | View the dashboard, run commands in the tester, and sync commands to Discord |
| Accepted read-only team member | View the dashboard, activity, and registry differences |

By default, the dashboard checks current application permissions with Discord before each management action. For reads it caches roles for up to 15 seconds. Sessions expire after eight hours or when the server restarts. Sign out from the dashboard header to end your session earlier.

To use your Nuxt app’s own permissions after Discord sign-in, register a [dashboard authorization hook](/guide/hooks#dashboard-authorization). An explicit management grant covers the entire protected app, including custom routes.

## Administrative audit log

The hosted server writes a `Dashboard audit` line with a JSON record for each command test, autocomplete request and manual sync by a signed-in user. Records include the timestamp, verified Discord user ID, action and outcome. A resolved command includes its canonical name. Outcomes are `ok`, `denied`, `error`, and `partial` for a sync that succeeded in only some scopes.

Use the [audit hook](/guide/hooks#dashboard-audit) to store records outside the server logs or to record changes made by your own settings routes. The dashboard’s **Activity** page shows live bot interactions separately.

## Pages

### Overview (`/discord`)

A dashboard home page showing at a glance:

- **Stat cards** — Counts for slash commands, context menus, and event listeners with sync status
- **Quick lists** — Commands (top 8), context menus by type, and listeners with event names

### Slash Commands (`/discord/slash-commands`)

Detailed command management with:

- **Option badges** — Type labels (`str`, `num`, `int`, `bool`, `user`, `role`, `@`, `file`), constraints, and autocomplete indicators
- **Metadata badges** — `nsfw`, `guild`, `no DM`, `restricted` tags
- **Sync status** — Whether each command matches Discord's registry
- **Play icon** — Open a draft of the selected command when you have management access. For a command with subcommands, choose which one to test.

Select an option with autocomplete and start typing to see suggestions from its handler. Use the arrow keys and Enter to choose a result, or click it. Once the draft is ready, press Enter to run it. On a touchscreen, tap the send arrow at the right of the composer. Use **Command language** to set the preview user’s Discord language for the picker, autocomplete and replies. It defaults to US English.

The tester runs commands and middleware in the running bot using a simulated direct message from a preview user. It records text, follow-ups, and private replies. Buttons, modal submissions, real Discord users and roles, file transfers, and changes that happen after a command finishes need a Discord interaction. Command code can still perform its own database writes or external calls.

### Context Menus (`/discord/context-menus`)

Lists all user and message context menus, grouped by type.

### Listeners (`/discord/listeners`)

Lists all event listeners with their event names and `once` flags.

### Activity Log (`/discord/activity`)

Live interaction history with:

- **Real-time streaming** — Shows incoming interactions over a development WebSocket or by polling the hosted bot
- **Stats** — Total interactions, commands, context menus, errors, average duration
- **Filtering** — Filter by type (commands, context menus, errors)
- **Pause/Resume** — Pause the stream to inspect entries

## File Links

In development, file paths on the slash commands, context menus, and listeners pages link directly to your editor via `vscode://file` URLs.

## Sync Status

Commands are compared against Discord's remote command registry:

| Status | Meaning |
| --- | --- |
| **synced** | Local and remote match |
| **added** | Exists locally but not on Discord |
| **changed** | Local differs from remote |
| **removed** | Exists on Discord but not locally |
| **conflict** | Multiple local commands with the same name |

## Syncing Commands

Click **Sync to Discord** to register all commands. The button is disabled if there are conflicts that need resolving first.

During development with HMR enabled, the dashboard updates in real-time as you edit command files.

## Client-Only Rendering

All dashboard pages are rendered client-side only (`ssr: false`) to avoid server-side rendering issues with the Nuxt UI components used in the interface.
