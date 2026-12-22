---
title: Installation
---

# Installation

## Prerequisites

- [Nuxt](https://nuxt.com/) 4.x
- [Discord.js](https://discord.js.org/) 14.x
- A [Discord application](https://discord.com/developers/applications) with a bot token

## Setup

Install the module and discord.js:

```bash
bun add nuxt-discord discord.js
```

Add the module to your `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['nuxt-discord'],
})
```

Create a `.env` file with your bot credentials:

```bash
DISCORD_TOKEN=your_bot_token
DISCORD_CLIENT_ID=your_application_id
```

Create your first command:

```ts
// discord/commands/ping.ts

/** A simple ping command */
export default () => 'pong!'
```

Start the dev server:

```bash
bun run dev
```

Your bot will connect and the `/ping` command will be available. Visit `http://localhost:3000/discord/slash-commands` to see the web dashboard.

## Deployment

Build for a long-running Node.js server and deploy the entire `.output` directory.

```bash
NITRO_PRESET=node-server bunx nuxt build
```

Set `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` in the service environment, then start one bot process:

```bash
node .output/server/index.mjs
```

For a local production run with credentials in a file, use `node --env-file=.env .output/server/index.mjs`. Nuxt loads `.env` during development. The built Node process reads the environment it receives at launch.

Keep one gateway process per bot. If the web app scales to multiple replicas or uses static hosting, run the gateway in a separate always-on service. To manage the deployed bot from a browser, [host a private dashboard](/dashboard#hosting-a-private-dashboard) and register its Discord callback.

### Check a deployment

Enable probes before building. This example keeps the bot’s data in a directory relative to the service working directory. Mount persistent storage there and keep it outside `.output`.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-discord'],
  discord: { health: true },
  nitro: {
    storage: { data: { driver: 'fs', base: './persistent-data' } },
  },
})
```

Probe the Node server directly. Both routes accept `GET` and `HEAD` without a session. Keep them on the internal network if you want the bot’s availability to stay private. The only response field is `ok`.

| Route | HTTP 200 | HTTP 503 |
| --- | --- | --- |
| `/__discord-health/live` | The server can answer HTTP requests | — |
| `/__discord-health/ready` | The bot is connected and all shards are ready | The bot is starting, stopped, reconnecting or running without a gateway |

```sh
curl --fail --silent --show-error --max-time 3 http://127.0.0.1:3000/__discord-health/live
curl --fail --silent --show-error --max-time 3 http://127.0.0.1:3000/__discord-health/ready
```

Wait for readiness before sending a test command in Discord. Check its reply and the dashboard’s registration diff. Readiness covers the gateway only. A reference-only service with `autoStart: false` can use the live probe.

For diagnostics, call `useDiscordClient().getHealth()` in server code. With the hosted dashboard enabled, signed-in readers and managers can also request `GET /api/discord/health`. This report is independent of the public probes.

- `gateway` tracks the last ready time, the start of the current outage, the number of unavailable shards and the number of distinct reconnect periods.
- `interactions` counts active, successful, failed, denied and timed-out dispatches. Timeouts include autocomplete fallbacks and dispatches still pending when their reactive scope expires. Normal cleanup after a reply has no effect. Dashboard simulations are excluded.
- `lastSuccessAt` and `lastFailureAt` are Unix timestamps in milliseconds, or `null` before the first event. Failures include timeouts. Counts reset with the process.

### Gateway recovery

Let Discord.js [resume interrupted sessions](https://docs.discord.com/developers/events/gateway#resuming). Use liveness for process restarts and readiness for deployment checks. A short outage can clear on its own.

With `autoStart` enabled, production exits with code 1 on invalid credentials, failed login or an unrecoverable gateway close. Configure a supervisor with backoff and a retry limit. If the service keeps exiting, check its credentials, enabled intents and outbound network access before retrying.

To bound a stalled login or reconnect, set `discord.gatewayTimeout` or launch with `NUXT_DISCORD_GATEWAY_TIMEOUT=120000` for a two-minute limit. Choose a value longer than your normal startup time. Repeated connection attempts share one deadline. Recovery clears it. The default is unlimited.

### Back up and restore

Nuxt Discord saves [managed registration scopes](/guide/guild-commands#existing-bots) in Nitro’s `data` mount. Include that mount, any app databases and files needed by your commands in the backup. Keep credentials in the service’s secret store.

1. Stop writes before copying file storage. Use the database’s snapshot or online backup facility for live databases.
2. Restore to a new directory or test database. Run integrity checks there and compare a known record with the snapshot.
3. Start the restored build in isolation with `NUXT_DISCORD_AUTO_START=false` and `NUXT_DISCORD_SYNC=false` to skip login and automatic registration. Use test credentials and read-only database access. Confirm the app can read the saved state.
4. For a rollback, stop the old gateway before starting its replacement. Keep sync disabled until you review the registration diff. Check readiness and run a command with a known result before resuming normal traffic.

## Project Structure

```
your-project/
├── discord/
│   ├── commands/       # Slash command files
│   │   └── ping.ts
│   └── locales/        # slash command translations (optional)
│       ├── ja.json
│       └── fr.json
├── nuxt.config.ts
└── .env
```
