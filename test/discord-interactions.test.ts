import type { ApplicationCommandOptionChoiceData, Interaction } from 'discord.js'
import type { SlashCommandReturnType, SlashCommandRuntime } from '../src/types'
import { Buffer } from 'node:buffer'
import { Readable } from 'node:stream'
import { inspect } from 'node:util'
import { ApplicationCommandOptionType, ApplicationCommandType, Attachment, AutocompleteInteraction, ButtonInteraction, ChatInputCommandInteraction, Client, ComponentType, EmbedBuilder, Events, InteractionCallbackResponse, InteractionResponse, InteractionResponseType, InteractionType, MessageFlags, MessagePayload, ModalSubmitInteraction, SnowflakeUtil, UserContextMenuCommandInteraction } from 'discord.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { DiscordClient } from '../src/runtime/server/utils/client'
import { MiddlewareError } from '../src/runtime/server/utils/defineMiddleware'
import { cooldown } from '../src/runtime/server/utils/middleware/cooldown'
import { requireRole } from '../src/runtime/server/utils/middleware/requireRole'
import { reply } from '../src/runtime/server/utils/reply'
import { useDiscordI18n } from '../src/runtime/server/utils/useDiscordI18n'

const hooks = vi.hoisted(() => ({ callHook: vi.fn(), hook: vi.fn() }))
vi.mock('nitropack/runtime', () => ({
  useNitroApp: () => ({ hooks }),
  useRuntimeConfig: () => ({ discord: { interactionTimeout: 0 } }),
}))
vi.mock('discord/i18n', async () => {
  const { createDiscordTranslator } = await import('../src/runtime/translation')
  return { default: createDiscordTranslator({
    fallbackLocale: 'en',
    messages: { en: { welcome: 'Hello, {name}!' }, ja: { welcome: '{name}さん、こんにちは！' } },
  }) }
})

const user = { id: '100000000000000002', username: 'reader', discriminator: '0', avatar: null }
const command: SlashCommandRuntime = { name: 'search', path: 'search.ts', description: 'Search', parents: [], options: [] }

describe('discord gateway interaction contracts', () => {
  let sdk: Client
  let bot: DiscordClient

  beforeEach(() => {
    vi.stubEnv('DISCORD_TOKEN', 'offline-test')
    vi.stubEnv('DISCORD_CLIENT_ID', '100000000000000001')
    hooks.callHook.mockReset()
    hooks.hook.mockClear()
    sdk = new Client({ intents: [] })
    vi.spyOn(sdk.rest, 'post').mockResolvedValue(undefined)
    vi.spyOn(sdk.rest, 'get').mockRejectedValue(new Error('Unexpected offline GET'))
    vi.spyOn(sdk.rest, 'delete').mockResolvedValue(undefined)
    vi.spyOn(sdk.rest, 'patch').mockResolvedValue({
      id: '100000000000000009',
      channel_id: '100000000000000004',
      author: user,
      type: 0,
      content: 'edited',
      timestamp: new Date().toISOString(),
      attachments: [],
      embeds: [],
      mentions: [],
    })
    bot = new DiscordClient()
  })
  afterEach(async () => {
    await sdk.destroy()
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  // discord.js constructs these from gateway payloads internally. Only REST is stubbed.
  function incoming<T extends Interaction>(ctor: { prototype: T }, type: InteractionType, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): T {
    return new (ctor as unknown as new (client: Client, payload: Record<string, unknown>) => T)(sdk, {
      id: SnowflakeUtil.generate().toString(),
      application_id: '100000000000000001',
      type,
      token: 'offline-interaction',
      data: { id: '100000000000000006', name: 'search', type: ApplicationCommandType.ChatInput, ...data },
      channel_id: '100000000000000004',
      version: 1,
      user,
      entitlements: [],
      authorizing_integration_owners: {},
      ...extra,
    })
  }

  function registerAutocomplete(autocomplete: () => ApplicationCommandOptionChoiceData[] | Promise<ApplicationCommandOptionChoiceData[]>, locale = 'en-US') {
    bot.addSlashCommand({
      ...command,
      options: [{ type: ApplicationCommandOptionType.String, name: 'query', varname: 'query', required: true, description: 'Search', hasAutocomplete: true }],
      optionMacros: { query: { autocomplete } },
    })
    return incoming(AutocompleteInteraction, InteractionType.ApplicationCommandAutocomplete, {
      options: [{ name: 'query', type: ApplicationCommandOptionType.String, value: 'a', focused: true }],
    }, { locale })
  }

  it('keeps user and guild translators bound to concurrent Discord invocations across await', async () => {
    expect(() => useDiscordI18n()).toThrow(/active Discord interaction/)
    const waiting = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    bot.addSlashCommand({ ...command, async execute() {
      const { t, locale } = useDiscordI18n()
      if (locale === 'ja') {
        started.resolve()
        await waiting.promise
      }
      const guild = useDiscordI18n({ audience: 'guild' })
      return [t('welcome', { name: 'Ada' }), guild.locale].join(' / ')
    } })
    const ja = bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand, {}, { locale: 'ja', guild_locale: 'en-GB' }))
    await started.promise
    const en = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand, {}, { locale: 'en-US' }))
    waiting.resolve()
    const result = await ja
    expect([en.status, result.status]).toEqual(['ok', 'ok'])
    const texts = vi.mocked(sdk.rest.post).mock.calls.map(([, options]) => (options!.body as { data: { content: string } }).data.content)
    expect(texts).toEqual(['Hello, Ada! / en', 'Adaさん、こんにちは！ / en'])
    en.dispose()
    result.dispose()
  })

  it('exposes the caller’s locale in context menus and autocomplete handlers', async () => {
    bot.addContextMenus([{ type: 'user', name: 'Greet', async execute() {
      await Promise.resolve()
      return useDiscordI18n({ audience: 'guild' }).t('welcome', { name: 'Ada' })
    } }])
    const menu = await bot.dispatchInteraction(incoming(UserContextMenuCommandInteraction, InteractionType.ApplicationCommand, {
      name: 'Greet',
      type: ApplicationCommandType.User,
      target_id: user.id,
      resolved: { users: { [user.id]: user } },
    }, { locale: 'ja' }))
    const complete = await bot.dispatchInteraction(registerAutocomplete(async () => {
      await Promise.resolve()
      return [{ name: useDiscordI18n().t('welcome', { name: 'Ada' }), value: 'id' }]
    }, 'ja'))
    expect([menu.status, complete.status]).toEqual(['ok', 'ok'])
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ content: 'Adaさん、こんにちは！' }) },
    }))
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      body: { type: InteractionResponseType.ApplicationCommandAutocompleteResult, data: { choices: [{ name: 'Adaさん、こんにちは！', value: 'id' }] } },
    }))
    menu.dispose()
    complete.dispose()
  })

  it.each([
    [0, '0 bytes'],
    [1, '1 byte'],
    [47, '47 bytes'],
    [1023, '1023 bytes'],
    [1024, '1.0 KB'],
    [2048, '2.0 KB'],
  ] as const)('reports a %i-byte attachment as %s privately without sharing its URL', async (size, expectedSize) => {
    const fileId = '100000000000000012'
    vi.stubGlobal('reply', reply)
    try {
      // The example uses the playground's Nitro auto-imports, supplied above for this test.
      const { default: inspectUpload } = await vi.importActual<{ default: (file: Attachment) => SlashCommandReturnType }>('../playground/discord/commands/upload')
      bot.addSlashCommand({
        ...command,
        name: 'upload',
        options: [{ type: ApplicationCommandOptionType.Attachment, name: 'file', varname: 'file', required: true, description: 'File', hasAutocomplete: false }],
        execute(file) {
          if (!(file instanceof Attachment))
            throw new TypeError('Expected a resolved Discord attachment')
          return inspectUpload(file)
        },
      })
      const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand, {
        name: 'upload',
        options: [{ type: ApplicationCommandOptionType.Attachment, name: 'file', value: fileId }],
        resolved: { attachments: { [fileId]: { id: fileId, filename: 'fixture.txt', size, content_type: 'text/plain', url: 'https://example.invalid/private-attachment' } } },
      })
      const result = await bot.dispatchInteraction(interaction)
      expect(result.status).toBe('ok')
      expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: {
        type: InteractionResponseType.ChannelMessageWithSource,
        data: expect.objectContaining({ content: `**fixture.txt**\nSize: ${expectedSize}\nType: text/plain`, flags: MessageFlags.Ephemeral, allowed_mentions: { parse: [] } }),
      } }))
      result.dispose()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([false, true])('acknowledges before reading a slow attachment (private: %s)', async (ephemeral) => {
    vi.useFakeTimers()
    const release = Promise.withResolvers<void>()
    const bytes = Buffer.from('slow upload')
    const stream = Readable.from((async function* () {
      await release.promise
      yield bytes
    })())
    const name = 'delayed.txt'
    const attachment = ref({ attachment: stream as Readable | Buffer, name })
    const content = ref('first')
    const builder = ephemeral ? reply.ephemeral : reply
    bot.addSlashCommand({ ...command, defer: 'public', execute: () => builder.file(attachment).send(content) })
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const run = bot.dispatchInteraction(interaction)
    try {
      await vi.advanceTimersByTimeAsync(3500)
      expect(sdk.rest.post).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
        body: { type: InteractionResponseType.DeferredChannelMessageWithSource, data: { flags: ephemeral ? MessageFlags.Ephemeral : 0 } },
      }))
      expect(sdk.rest.patch).not.toHaveBeenCalled()
    }
    finally {
      release.resolve()
    }
    const result = await run
    expect(result.status).toBe('ok')
    expect(sdk.rest.patch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/messages/%40original'), expect.objectContaining({
      body: expect.objectContaining({ content: 'first' }),
      files: [expect.objectContaining({ data: bytes, name })],
    }))
    content.value = 'updated'
    attachment.value = { attachment: Buffer.from('new bytes'), name: 'updated.txt' }
    await vi.advanceTimersByTimeAsync(0)
    expect(sdk.rest.patch).toHaveBeenLastCalledWith(expect.stringContaining('/messages/%40original'), expect.objectContaining({
      body: expect.objectContaining({ content: 'updated' }),
      files: [expect.objectContaining({ name: 'updated.txt', data: Buffer.from('new bytes') })],
    }))
    expect(sdk.rest.post).toHaveBeenCalledOnce()
    result.dispose()
  })

  it('preserves an already resolved stream and the direct discord.js reply handle', async () => {
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const bytes = Buffer.from('resolved once')
    const payload = await MessagePayload.create(interaction, { files: [{ attachment: Readable.from([bytes]), name: 'note.txt' }] }).resolveBody().resolveFiles()
    let response
    bot.addSlashCommand({
      ...command,
      defer: 'private',
      async execute() {
        response = await interaction.reply(payload)
      },
    })
    const result = await bot.dispatchInteraction(interaction)
    expect(result.status).toBe('ok')
    expect(response).toBeInstanceOf(InteractionResponse)
    expect(interaction.ephemeral).toBe(true)
    expect(sdk.rest.post).toHaveBeenCalledOnce()
    expect(sdk.rest.patch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/messages/%40original'), expect.objectContaining({
      body: expect.objectContaining({ attachments: [expect.objectContaining({ id: '0' })] }),
      files: [expect.objectContaining({ data: bytes, name: 'note.txt' })],
    }))
    result.dispose()
  })

  it('reuses the buffered bytes if the timer already deferred a direct file reply', async () => {
    vi.useFakeTimers()
    const gate = Promise.withResolvers<void>()
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const bytes = Buffer.from('buffered upload')
    const payload = await MessagePayload.create(interaction, { files: [Readable.from([bytes])] }).resolveFiles()
    bot.addSlashCommand({
      ...command,
      defer: 'public',
      async execute() {
        await gate.promise
        await interaction.reply(payload)
      },
    })
    const run = bot.dispatchInteraction(interaction)
    await vi.advanceTimersByTimeAsync(2100)
    expect(interaction.deferred).toBe(true)
    gate.resolve()
    const result = await run
    expect(result.status).toBe('ok')
    expect(sdk.rest.post).toHaveBeenCalledOnce()
    expect(sdk.rest.patch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/messages/%40original'), expect.objectContaining({
      files: [expect.objectContaining({ data: bytes })],
    }))
    result.dispose()
  })

  it('preserves an explicit discord.js initial callback response for an attachment', async () => {
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    vi.mocked(sdk.rest.post).mockResolvedValue({ interaction: { id: interaction.id, type: InteractionType.ApplicationCommand } })
    let response
    bot.addSlashCommand({
      ...command,
      defer: 'public',
      async execute() {
        response = await interaction.reply({ files: [Buffer.from('inline')], withResponse: true })
      },
    })
    const result = await bot.dispatchInteraction(interaction)
    expect(result.status).toBe('ok')
    expect(response).toBeInstanceOf(InteractionCallbackResponse)
    expect(sdk.rest.patch).not.toHaveBeenCalled()
    result.dispose()
  })

  it('leaves the initial file callback under manual control when the command opts out', async () => {
    bot.addSlashCommand({ ...command, defer: 'manual', execute: () => reply.file(Buffer.from('inline')).send('hello') })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(result.status).toBe('ok')
    expect(sdk.rest.post).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ content: 'hello' }) },
      files: [expect.objectContaining({ data: Buffer.from('inline') })],
    }))
    expect(sdk.rest.patch).not.toHaveBeenCalled()
    result.dispose()
  })

  it('retains supported reply fields when discord.js serializes the callback', async () => {
    bot.addSlashCommand({ ...command, execute: () => reply('hello', {
      embeds: [new EmbedBuilder().setDescription('first frame')],
      allowedMentions: { parse: [] },
    }) })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(result.status).toBe('ok')
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ content: 'hello', embeds: [{ description: 'first frame' }], allowed_mentions: { parse: [] } }) },
    }))
    result.dispose()
  })

  it('keeps raw interaction data and REST failures out of console and activity history', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => {})
    hooks.callHook.mockImplementation(async (name, event) => {
      for (const [hookName, handler] of hooks.hook.mock.calls) {
        if (name === hookName)
          await handler(event)
      }
    })
    const failure = Object.assign(new Error('fixture-exception-content'), {
      code: 50035,
      status: 400,
      url: 'https://discord.invalid/webhooks/id/fixture-webhook-token',
      requestBody: { json: { content: 'fixture-private-reply' } },
    })
    bot.addSlashCommand({ ...command, execute: () => {
      throw failure
    } })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand, {
      options: [{ type: ApplicationCommandOptionType.String, name: 'query', value: 'fixture-private-argument' }],
    }, { token: 'fixture-interaction-token' }))
    expect(result).toMatchObject({ status: 'error', detail: 'fixture-exception-content' })
    expect(hooks.callHook).toHaveBeenCalledWith('discord:client:error', expect.objectContaining({ error: failure }))
    const log = inspect(output.mock.calls, { depth: 8 })
    const exposed = [...log.matchAll(/fixture-[\w-]+/g)].map(match => match[0])
    expect(exposed).toEqual([])
    expect(log).toContain('50035')
    expect(log).toContain('400')
    const activity = inspect(bot.getActivityLog())
    expect(activity).not.toContain('fixture-')
    expect(activity).toContain('HTTP 400, code 50035')
  })

  it('returns the specific denial to the user without copying it to activity or console', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => {})
    const reason = 'fixture-private-denial'
    bot.addSlashCommand({ ...command, middlewareEntries: [{ name: 'check', fn: () => {
      throw new MiddlewareError(reason)
    } }] })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(result).toMatchObject({ status: 'denied', detail: reason })
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ content: reason, flags: MessageFlags.Ephemeral }) },
    }))
    expect(bot.getActivityLog().at(-1)).toMatchObject({ status: 'denied', detail: 'Denied by middleware' })
    expect(inspect(output.mock.calls)).not.toContain(reason)
  })

  it('releases a command’s actual SDK collector when the started client stops', async () => {
    vi.spyOn(Client.prototype, 'login').mockImplementation(async function (this: Client<true>) {
      this.emit(Events.ClientReady, this)
      return 'offline'
    })
    await bot.start({ intents: [], deferOnPromise: false })
    bot.addSlashCommand({ ...command, execute: () => reply.button('Open', () => {}, { customId: 'open' }).send('Press') })
    const before = sdk.listenerCount(Events.InteractionCreate)
    await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(sdk.listenerCount(Events.InteractionCreate)).toBe(before + 1)
    await bot.stop()
    expect(sdk.listenerCount(Events.InteractionCreate)).toBe(before)
  })

  it('resolves role ids from uncached interaction members', async () => {
    const role = '100000000000000007'
    bot.addSlashCommand({ ...command, middlewareEntries: [{ ...requireRole, options: { roleId: role } }], execute: () => 'allowed' })
    for (const [roles, status] of [[[role], 'ok'], [[], 'denied']] as const) {
      const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand, {}, { guild_id: '100000000000000005', member: { user, roles } })
      const result = await bot.dispatchInteraction(interaction)
      expect(result.status).toBe(status)
      result.dispose()
    }
  })

  it('limits each context menu independently and releases expired cooldowns', async () => {
    vi.useFakeTimers()
    const middlewareEntries = [{ ...cooldown, options: { seconds: 5 } }]
    bot.addContextMenus([
      { name: 'Inspect', type: 'user', middlewareEntries, execute: () => 'inspected' },
      { name: 'Lookup', type: 'user', middlewareEntries, execute: () => 'found' },
    ])
    const run = async (name: string) => {
      const result = await bot.dispatchInteraction(incoming(UserContextMenuCommandInteraction, InteractionType.ApplicationCommand, {
        type: ApplicationCommandType.User,
        name,
        target_id: user.id,
        resolved: { users: { [user.id]: user } },
      }))
      result.dispose()
      return result.status
    }
    expect(await run('Inspect')).toBe('ok')
    expect(await run('Inspect')).toBe('denied')
    expect(await run('Lookup')).toBe('ok')
    await vi.advanceTimersByTimeAsync(60_100)
    expect(vi.getTimerCount()).toBe(0)
    expect(await run('Inspect')).toBe('ok')
    await vi.advanceTimersByTimeAsync(60_100)
  })

  it('returns at most 25 choices for a single autocomplete interaction', async () => {
    const choices = Array.from({ length: 30 }, (_, i) => ({ name: String(i), value: String(i) }))
    const result = await bot.dispatchInteraction(registerAutocomplete(() => choices))
    expect(result.status).toBe('ok')
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ApplicationCommandAutocompleteResult, data: { choices: choices.slice(0, 25) } },
    }))
  })

  it('cancels pending gateway acknowledgements and autocomplete when the runtime stops', async () => {
    vi.useFakeTimers()
    bot.startScope()
    const wait = Promise.withResolvers<string>()
    const choices = Promise.withResolvers<ApplicationCommandOptionChoiceData[]>()
    const autocomplete = bot.dispatchInteraction(registerAutocomplete(() => choices.promise))
    bot.addSlashCommand({ ...command, defer: 'private', execute: () => wait.promise })
    const slash = bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    await vi.advanceTimersByTimeAsync(100)
    bot.stopScope()
    await vi.advanceTimersByTimeAsync(3000)
    wait.resolve('too late')
    choices.resolve([])
    await Promise.all([autocomplete, slash])
    expect(sdk.rest.post).not.toHaveBeenCalled()
  })

  it('keeps existing flags when composing a ref with a private reply', async () => {
    const flags = ref(MessageFlags.SuppressEmbeds as const)
    bot.addSlashCommand({ ...command, execute: () => reply.flags(flags).ephemeral('details') })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ flags: MessageFlags.Ephemeral | MessageFlags.SuppressEmbeds }) },
    }))
    result.dispose()
  })

  it('acknowledges slow autocomplete before the Discord deadline and ignores late results', async () => {
    vi.useFakeTimers()
    const gate = Promise.withResolvers<ApplicationCommandOptionChoiceData[]>()
    const run = bot.dispatchInteraction(registerAutocomplete(() => gate.promise))
    expect(bot.getHealth().interactions.active).toBe(1)
    await vi.advanceTimersByTimeAsync(2500)
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ApplicationCommandAutocompleteResult, data: { choices: [] } },
    }))
    gate.resolve([{ name: 'late', value: 'late' }])
    await run
    expect(sdk.rest.post).toHaveBeenCalledOnce()
    expect(bot.getHealth().interactions).toMatchObject({
      active: 0,
      succeeded: 0,
      timedOut: 1,
      lastFailureAt: expect.any(Number),
      lastSuccessAt: null,
    })
  })

  it('acknowledges slow context menus before their initial response expires', async () => {
    vi.useFakeTimers()
    vi.spyOn(Client.prototype, 'login').mockImplementation(async function (this: Client<true>) {
      this.emit(Events.ClientReady, this)
      return 'offline'
    })
    await bot.start({ intents: [], deferOnPromise: true })
    const gate = Promise.withResolvers<void>()
    bot.addContextMenus([{ name: 'Inspect', type: 'user', execute: async () => {
      await gate.promise
      return reply.ephemeral('finished')
    } }])
    const interaction = incoming(UserContextMenuCommandInteraction, InteractionType.ApplicationCommand, {
      type: ApplicationCommandType.User,
      name: 'Inspect',
      target_id: user.id,
      resolved: { users: { [user.id]: user } },
    })
    const run = bot.dispatchInteraction(interaction)
    await vi.advanceTimersByTimeAsync(2100)
    expect(interaction.deferred).toBe(true)
    expect(interaction.ephemeral).toBe(true)
    gate.resolve()
    expect((await run).status).toBe('ok')
    expect(sdk.rest.patch).toHaveBeenCalledOnce()
    const edit = vi.mocked(sdk.rest.patch).mock.calls[0]![1]!.body as { content: string, flags?: number }
    expect(edit.content).toBe('finished')
    expect((edit.flags ?? 0) & MessageFlags.Ephemeral).toBe(0)
    await bot.stop()
  })

  it('delivers the private fallback even when an error hook throws', async () => {
    hooks.callHook.mockImplementation(async (name) => {
      if (name === 'discord:client:error' || name === 'discord:interaction:after')
        throw new Error('reporter offline')
    })
    bot.addSlashCommand({ ...command, execute: () => {
      throw new Error('handler failed')
    } })
    const result = await bot.dispatchInteraction(incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand))
    expect(result).toMatchObject({ status: 'error', detail: 'handler failed' })
    expect(sdk.rest.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining({ flags: MessageFlags.Ephemeral }) },
    }))
  })

  it('acknowledges a failing button privately and stops the actual SDK collector on disposal', async () => {
    const executeButton = vi.fn(() => {
      throw new Error('button failed')
    })
    bot.addSlashCommand({ ...command, execute: () => reply.button('Open', executeButton, { customId: 'open' }).send('Press') })
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const result = await bot.dispatchInteraction(interaction)
    expect(result.status).toBe('ok')
    const button = incoming(ButtonInteraction, InteractionType.MessageComponent, { component_type: ComponentType.Button, custom_id: 'open' }, {
      message: {
        id: '100000000000000008',
        channel_id: interaction.channelId,
        author: user,
        type: 0,
        content: 'Press',
        timestamp: new Date().toISOString(),
        attachments: [],
        embeds: [],
        mentions: [],
        components: [],
      },
    })
    const followUp = vi.spyOn(button, 'followUp').mockResolvedValue({} as never)
    sdk.emit(Events.InteractionCreate, button)
    await vi.waitFor(() => expect(followUp).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral })))
    expect(executeButton).toHaveBeenCalledOnce()
    expect(button.deferred).toBe(true)
    result.dispose()
    expect(sdk.listenerCount(Events.InteractionCreate)).toBe(0)
  })

  it('assigns a reusable modal a fresh id each time and releases pending submissions on disposal', async () => {
    const builder = reply.modal('Look up', { query: 'short' }, () => 'received')
    const scope = effectScope()
    const first = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const second = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const runs = scope.run(() => [builder.call(bot, first, bot), builder.call(bot, second, bot)])!
    await vi.waitFor(() => expect(sdk.listenerCount(Events.InteractionCreate)).toBe(2))
    const ids = vi.mocked(sdk.rest.post).mock.calls.map(([, req]) => (req!.body as { data: { custom_id: string } }).data.custom_id)
    expect(new Set(ids).size).toBe(2)
    scope.stop()
    await Promise.all(runs)
    expect(sdk.listenerCount(Events.InteractionCreate)).toBe(0)
  })

  it('gives a slow modal callback its own acknowledgement and finishes the private result', async () => {
    vi.useFakeTimers()
    const gate = Promise.withResolvers<void>()
    const handler = reply.modal('Look up', { query: 'short' }, () => gate.promise)
    const opening = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const run = handler.call(bot, opening, bot)
    await vi.advanceTimersByTimeAsync(0)
    const body = vi.mocked(sdk.rest.post).mock.calls[0]![1]!.body as { data: { custom_id: string } }
    const submission = incoming(ModalSubmitInteraction, InteractionType.ModalSubmit, {
      custom_id: body.data.custom_id,
      components: [{ type: 1, components: [{ type: 4, custom_id: 'query', value: 'hello' }] }],
    })
    sdk.emit(Events.InteractionCreate, submission)
    await vi.advanceTimersByTimeAsync(2200)
    expect(submission.deferred).toBe(true)
    expect(submission.ephemeral).toBe(true)
    gate.resolve()
    await run
    expect(sdk.rest.patch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: expect.objectContaining({ content: 'Submitted.' }),
    }))
  })

  it.each([undefined, 'Thanks!'])('acknowledges a slash-command modal submission with result %s', async (result) => {
    const onSubmit = vi.fn(() => result)
    const handler = reply.modal('Look up', { query: 'short' }, onSubmit)
    const interaction = incoming(ChatInputCommandInteraction, InteractionType.ApplicationCommand)
    const run = handler.call(bot, interaction, bot)
    await vi.waitFor(() => expect(sdk.listenerCount(Events.InteractionCreate)).toBe(1))
    const body = vi.mocked(sdk.rest.post).mock.calls[0]![1]!.body as { data: { custom_id: string } }
    const submission = incoming(ModalSubmitInteraction, InteractionType.ModalSubmit, {
      custom_id: body.data.custom_id,
      components: [{ type: 1, components: [{ type: 4, custom_id: 'query', value: 'hello' }] }],
    })
    sdk.emit(Events.InteractionCreate, submission)
    await run
    expect(onSubmit).toHaveBeenCalledWith({ query: 'hello' }, submission)
    expect(sdk.rest.post).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      body: { type: InteractionResponseType.ChannelMessageWithSource, data: expect.objectContaining(result ? { content: result } : { flags: MessageFlags.Ephemeral }) },
    }))
  })
})
