import type { CommandInteraction, InteractionDeferReplyOptions, InteractionEditReplyOptions, InteractionReplyOptions, MessageCreateOptions, MessageFlagsResolvable, ModalSubmitInteraction } from 'discord.js'
import type { MessageSenderConfig, SentMessage } from './server/utils/messageSender'
import { MessageFlags, MessageFlagsBitField, MessagePayload } from 'discord.js'
import { logDiscordFailure } from './diagnostics'

type ReplyInteraction = CommandInteraction | ModalSubmitInteraction

export type DeferPolicy = 'public' | 'private' | 'manual'
interface AutomaticDefer {
  policy?: DeferPolicy
  pending: Promise<unknown>
}
const policies = new WeakMap<ReplyInteraction, DeferPolicy>()
const automatic = new WeakMap<ReplyInteraction, AutomaticDefer>()

// The gateway requires acknowledgement within three seconds. Leave headroom
// for the HTTP request while letting fast handlers choose their own response.
export function scheduleAcknowledgement(interaction: ReplyInteraction, policy?: DeferPolicy, allowTimer = true) {
  if (policy)
    policies.set(interaction, policy)
  if (policy === 'manual')
    return () => {}
  const elapsed = Date.now() - (interaction.createdTimestamp ?? Date.now())
  const originalDefer = interaction.deferReply
  const restoreMethods: Array<() => void> = []
  const timer = allowTimer
    ? setTimeout(() => {
        if (interaction.replied || interaction.deferred)
          return
        const pending = originalDefer.call(interaction, policy === 'public' ? {} : { flags: MessageFlags.Ephemeral })
        automatic.set(interaction, { policy, pending })
        void pending.catch(error => logDiscordFailure('Could not defer interaction:', error))
      }, Math.max(0, 1800 - elapsed))
    : undefined
  timer?.unref()
  const cancel = () => {
    clearTimeout(timer)
    for (const restore of restoreMethods.splice(0))
      restore()
  }

  // discord.js marks an interaction acknowledged only after its HTTP call
  // returns. Cancel before a direct reply/defer/modal starts, even on slow HTTP.
  for (const method of ['reply', 'deferReply', 'showModal'] as const) {
    const original = Reflect.get(interaction, method)
    if (typeof original !== 'function')
      continue
    const descriptor = Object.getOwnPropertyDescriptor(interaction, method)
    Object.defineProperty(interaction, method, {
      configurable: true,
      writable: true,
      value(this: ReplyInteraction, ...args: unknown[]) {
        cancel()
        const ack = automatic.get(this)
        if (method === 'reply') {
          const payload = args[0] as string | MessagePayload | InteractionReplyOptions
          const options = (typeof payload === 'string' ? { content: payload } : payload instanceof MessagePayload ? payload.options : payload) as InteractionReplyOptions
          const opts = policy === 'private' ? withPrivateFlag(options) : options
          const source = payload instanceof MessagePayload ? payload : undefined
          if (ack)
            return interactionSender(this, source).send(opts)
          if (!this.deferred && !this.replied && canDeferFiles(opts)) {
            return sendInitialFiles(this, opts, source)
              .then(({ response, message }) => opts.fetchReply ? message : response)
          }
          if (policy === 'private')
            return Reflect.apply(original, this, [opts])
        }
        if (method === 'deferReply') {
          const opts = (args[0] ?? {}) as InteractionDeferReplyOptions
          if (ack) {
            if (ack.policy === 'public' && isPrivate(opts))
              throw new Error('This interaction was already deferred publicly. Declare defer: \'private\' or \'manual\' before running this command.')
            if (opts.withResponse)
              throw new Error('To receive the original acknowledgement callback, declare defer: \'manual\'.')
            return opts.fetchReply ? ack.pending.then(() => this.fetchReply()) : ack.pending
          }
          if (policy === 'private')
            return Reflect.apply(original, this, [{ ...opts, flags: MessageFlags.Ephemeral }])
        }
        if (method === 'showModal' && ack)
          throw new Error('Discord requires a modal to be the first response. For a slow modal command, declare defer: \'manual\' and acknowledge within three seconds.')
        return Reflect.apply(original, this, args)
      },
    })
    restoreMethods.push(() => {
      if (descriptor)
        Object.defineProperty(interaction, method, descriptor)
      else
        Reflect.deleteProperty(interaction, method)
    })
  }
  return cancel
}

function isPrivate(opts: InteractionReplyOptions | InteractionDeferReplyOptions) {
  return opts.ephemeral || new MessageFlagsBitField(opts.flags as MessageFlagsResolvable).has(MessageFlags.Ephemeral)
}

function withPrivateFlag(opts: InteractionReplyOptions) {
  const flags = new MessageFlagsBitField(opts.flags as MessageFlagsResolvable).add(MessageFlags.Ephemeral)
  return { ...opts, flags: flags.bitfield as InteractionReplyOptions['flags'] }
}

// Discord only accepts SUPPRESS_EMBEDS and IS_COMPONENTS_V2 on a webhook
// message edit. Initial response visibility is already fixed by this point.
function editOptions(options: InteractionReplyOptions): InteractionEditReplyOptions {
  const { flags, ephemeral: _ephemeral, withResponse: _withResponse, fetchReply: _fetchReply, tts: _tts, ...editable } = options
  if (flags == null)
    return editable
  const bits = new MessageFlagsBitField(flags as MessageFlagsResolvable).bitfield
  const writable = bits & (MessageFlags.SuppressEmbeds | MessageFlags.IsComponentsV2)
  return { ...editable, flags: writable as InteractionEditReplyOptions['flags'] }
}

// These options need the original message-creation callback and cannot be represented by an edit.
function canDeferFiles(opts: InteractionReplyOptions) {
  return opts.files?.length && !opts.withResponse && !opts.tts
    && !new MessageFlagsBitField(opts.flags as MessageFlagsResolvable).any(MessageFlags.SuppressNotifications | MessageFlags.IsVoiceMessage)
}

function withResolvedFiles<T extends InteractionEditReplyOptions | InteractionReplyOptions>(interaction: ReplyInteraction, opts: T, source?: MessagePayload): T | MessagePayload {
  if (!source?.files && !source?.body)
    return opts
  // A resolved MessagePayload may contain a stream that has already been consumed.
  const payload = MessagePayload.create(interaction.webhook, opts)
  payload.files = source.files
  if (source.body) {
    // Resolving a prepared body again would append its generated attachment IDs twice.
    payload.body = {
      ...source.body,
      flags: opts.flags == null ? undefined : new MessageFlagsBitField(opts.flags as MessageFlagsResolvable).bitfield,
      tts: 'tts' in opts ? opts.tts : undefined,
    }
  }
  return payload
}

async function sendInitialFiles(interaction: ReplyInteraction, opts: InteractionReplyOptions, source?: MessagePayload) {
  const response = await interaction.deferReply(isPrivate(opts) ? { flags: MessageFlags.Ephemeral } : {})
  const message = await interaction.editReply(withResolvedFiles(interaction, editOptions(opts), source))
  return { response, message }
}

export function wasAutomaticallyDeferred(interaction: ReplyInteraction) {
  return automatic.has(interaction)
}

export function interactionSender(interaction: ReplyInteraction, source?: MessagePayload): Omit<MessageSenderConfig, 'send'> & { send: (opts: InteractionReplyOptions | MessageCreateOptions) => Promise<SentMessage> } {
  let method: 'followUp' | 'editReply' | 'reply'
  return {
    async send(options) {
      let opts = options as InteractionReplyOptions
      const policy = policies.get(interaction)
      if (!interaction.replied && policy === 'private' && !isPrivate(opts))
        opts = withPrivateFlag(opts)
      const ack = automatic.get(interaction)
      if (ack)
        await ack.pending
      method = interaction.replied ? 'followUp' : interaction.deferred ? 'editReply' : 'reply'
      if (method === 'reply' && policy !== 'manual' && canDeferFiles(opts)) {
        method = 'editReply'
        return (await sendInitialFiles(interaction, opts)).message
      }
      if (method === 'editReply') {
        const explicitlyPrivate = isPrivate(opts)
        const originalPrivate = ack ? ack.policy !== 'public' : interaction.ephemeral
        // Discord locks visibility on the first acknowledgement. Never put a
        // private payload into a public original, even after a manual deferral.
        if ((explicitlyPrivate && originalPrivate === false)
          || (ack && explicitlyPrivate !== originalPrivate)) {
          await interaction.editReply({ content: 'Preparing reply…' })
          method = 'followUp'
          const message = await interaction.followUp(withResolvedFiles(interaction, opts, source))
          await interaction.deleteReply().catch(error => logDiscordFailure('Could not remove acknowledgement:', error))
          return message
        }
        return interaction.editReply(withResolvedFiles(interaction, editOptions(opts), source))
      }
      return interaction[method](withResolvedFiles(interaction, opts, source)) as Promise<SentMessage>
    },
    edit(msg, options: MessageCreateOptions) {
      const opts = editOptions(options as InteractionReplyOptions)
      if (method === 'editReply' || 'resource' in msg)
        return interaction.editReply(opts)
      if (method === 'followUp' && 'id' in msg && interaction.webhook)
        return interaction.webhook.editMessage(msg.id, opts)
      return msg.edit(opts)
    },
  }
}
