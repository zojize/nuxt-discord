---
title: Hooks
---

# Runtime Hooks

Nuxt Discord provides Nitro hooks for customizing bot behavior at runtime.

## Available Hooks

### `discord:client:config`

Called before the Discord client connects. Use this to set presence, activity, or other client options:

```ts
// server/plugins/discord.ts
export default defineNitroPlugin(async (nitro) => {
  nitro.hooks.hook('discord:client:config', (options) => {
    options.presence = {
      status: 'online',
      activities: [{
        name: 'Powered by Nuxt',
        type: 0, // Playing
      }],
    }
  })
})
```

### `discord:client:ready`

Fired when the bot has successfully connected to Discord:

```ts
nitro.hooks.hook('discord:client:ready', (client) => {
  console.log('Bot is online!')
  console.log(`Connected to ${client.internalClient?.guilds.cache.size} guilds`)
})
```

### `discord:client:error`

The built-in logger records the event type and available Discord or HTTP error codes. Custom server hooks receive the original error and interaction, which can include private command arguments, reply content and interaction tokens. Select the fields your own logger needs.

```ts
nitro.hooks.hook('discord:client:error', (error) => {
  switch (error.type) {
    case 'UnknownSlashCommandError':
      console.warn('Unknown command:', error.interaction.commandName)
      break
    case 'SlashCommandExecutionError':
      console.error('Command failed:', error.interaction.commandName)
      break
    case 'SlashCommandRegistrationError':
      console.error('Registration failed')
      break
    case 'MissingRequiredOptionError':
      console.warn('Missing option:', error.option)
      break
  }
})
```

### Interaction lifecycle

`discord:interaction:before` runs before middleware on slash commands and context menus. `discord:interaction:denied` includes the reason when middleware stops execution. `discord:interaction:after` receives `status` (`ok`, `denied`, or `error`) and optional `detail`. The activity log records the status and available error codes. Free-form error messages and denial reasons are available to the server hook. Dashboard simulations run command middleware in isolation and omit these live lifecycle notifications.

### Dashboard authorization

The hosted dashboard calls `discord:dashboard:authorize` on every protected request after verifying the Discord session and request origin. The hook receives the H3 `event`, verified Discord `userId`, `requiredAccess` (`read` or `manage`) and `setAccess`. It runs independently of the [command reference audience](/guide/command-reference#choose-who-can-read-it).

This example uses a Nuxt Auth Utils session with a linked Discord ID. A matching session is required in addition to the [default Discord permissions](/dashboard#dashboard-permissions).

```ts
// server/plugins/dashboard.ts
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('discord:dashboard:authorize', async ({ event, userId, setAccess }) => {
    const { user } = await getUserSession(event)
    if (user?.discordId !== userId)
      setAccess('forbidden')
  })
})
```

| Hook decision | Result |
| --- | --- |
| Return without calling `setAccess` | Use Discord application ownership and team roles. |
| `setAccess('forbidden')` | Deny the request with HTTP 403. |
| `setAccess('read')` | Grant dashboard reads and registry comparisons. Management requests still receive HTTP 403. |
| `setAccess('manage')` | Grant management access to the entire protected Nuxt application. |

Explicit grants replace the Discord role lookup for that request, including for users outside the application team. To use your own role system, grant access only after checking the verified user against your server-side policy. Deny everyone else explicitly. If multiple plugins decide, the most restrictive result wins. A thrown error returns HTTP 503.

### Dashboard audit

Use `discord:dashboard:audit` to collect [administrative audit records](/dashboard#administrative-audit-log). The server writes its log entry before calling the hook. The hook receives an immutable `DashboardAuditEntry` with `timestamp`, `userId`, `action`, `status` and an optional `command`. Arguments, autocomplete text, settings values and reply content stay out of the record.

```ts
// server/plugins/dashboard-audit.ts
import { randomUUID } from 'node:crypto'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('discord:dashboard:audit', async (entry) => {
    await useStorage('data').setItem(`dashboard-audit:${randomUUID()}`, entry)
  })
})
```

The request waits for the hook. If the hook throws, the server logs the failure and preserves the action’s result. Configure retention on the storage backend you use.

To audit an app’s own settings changes, wrap the save in `auditDiscordSettings(event, save)` inside a hosted dashboard write route. The helper requires a verified manager and records `settings` with `ok` when the callback resolves or `error` when it throws. Development servers and reference-only builds have no hosted dashboard session, so the helper rejects the write.

```ts
// server/api/settings.post.ts
export default defineEventHandler(event => auditDiscordSettings(event, async () => {
  const body = await readBody(event)
  if (typeof body?.announcements !== 'boolean')
    throw createError({ statusCode: 400 })
  await useStorage('data').setItem('settings:announcements', body.announcements)
  return { saved: true }
}))
```

## Server-Side Client Access

Access the Discord client from any server route or plugin:

```ts
// server/api/bot-status.get.ts
export default defineEventHandler(() => {
  const client = useDiscordClient()
  return {
    ready: client.isReady(),
    guilds: client.internalClient?.guilds.cache.size ?? 0,
    commands: client.getSlashCommands().length,
  }
})
```

## Using `useInteraction`

Inside a command, access the raw Discord interaction:

```ts
export default defineSlashCommand(async (text: string) => {
  const interaction = useInteraction()

  if (interaction?.channel) {
    await interaction.channel.send(text)
    return reply.ephemeral(`Sent to ${interaction.channel.name}`)
  }

  return reply.ephemeral('No channel context')
})
```
