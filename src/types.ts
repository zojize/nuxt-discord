import type { APIInteractionDataResolvedGuildMember, APIRole, Attachment, ChatInputCommandInteraction, ClientOptions, CommandInteractionOption, GuildMember, LocalizationMap, Role, User } from 'discord.js'
import type { H3Event } from 'h3'
import type { ListenOptions } from 'listhen'
import type { MaybeRef } from 'vue'
import type { DiscordLocale } from './runtime/localization'
import type { DiscordClient } from './runtime/server/utils/client'
import type { DescribeOptionOptions, IntegerOption, NumberOption, StringOption } from './runtime/server/utils/describeOption'
import { ApplicationCommandOptionType } from 'discord.js'

export interface NuxtDiscordOptions {
  /**
   * Options passed to the internal Discord client.
   * Use the 'nitro:client:config' hook to configure
   * client options in runtime.
   *
   * @default { intents: [GatewayIntentBits.Guilds] }
   */
  client: ClientOptions & {
    /**
     * Automatically acknowledge a slash command whose reply approaches Discord’s deadline.
     * The default acknowledgement is private. Fast commands reply directly.
     *
     * @default true
     */
    deferOnPromise?: boolean
  }

  /**
   * The directory to scan for nuxt-discord related
   * files, such as slash commands.
   *
   * @default 'discord'
   */
  dir: string

  /**
   * Start the Discord client on init.
   *
   * @default true
   */
  autoStart: boolean

  /** Exit an auto-started production process after this many ms without a ready gateway. Disabled by default. */
  gatewayTimeout?: number

  /** Serve unauthenticated liveness and gateway readiness checks. Disabled by default. */
  health?: boolean

  /** Build the authenticated dashboard into the production Node server. */
  dashboard?: boolean

  /** Publish the generated command reference. Disabled by default. */
  reference?: false | DiscordReferenceOptions

  /**
   * Timeout in milliseconds before an interaction's reactive scope is disposed.
   * This cleans up watchers (reactive replies) and component collectors (buttons).
   * Defaults to Discord's interaction token lifetime (15 minutes).
   * Set to `0` to disable automatic cleanup.
   */
  interactionTimeout?: number

  /**
   * Guild IDs to register guild-specific commands to.
   * Commands tagged with `@guild` will be registered to these guilds
   * instead of globally. Useful for development (instant updates)
   * or server-specific commands.
   *
   * Can also be set via the DISCORD_GUILD_ID environment variable
   * (comma-separated for multiple guilds).
   */
  guilds?: string[]

  /**
   * HMR options
   */
  watch: Partial<ListenOptions> & {
    /**
     * Enable or disable HMR for slash commands.
     *
     * @default true
     */
    enabled?: boolean

    /**
     * Whether to automatically register and update
     * slash commands on the Discord client.
     */
    sync?: false | {
      /**
       * Milliseconds to debounce before updating
       * on HMR events.
       *
       * @default 1000
       */
      debounce?: number
    }
  }
}

export interface DiscordRuntimeConfig {
  client: NuxtDiscordOptions['client']
  autoStart: boolean
  gatewayTimeout: number
  sync: NuxtDiscordOptions['watch']['sync']
  guilds: string[]
  dir: string
  buildDir: string
  rootDir: string
  interactionTimeout?: number
}

export const slashCommandOptionTypeIdentifiers = [
  'number',
  'integer',
  'string',
  'boolean',
  'User',
  'Channel',
  'Role',
  'Mentionable',
  'Attachment',
] as const

export const typeIdentifierToEnum = {
  number: ApplicationCommandOptionType.Number,
  integer: ApplicationCommandOptionType.Integer,
  string: ApplicationCommandOptionType.String,
  boolean: ApplicationCommandOptionType.Boolean,
  User: ApplicationCommandOptionType.User,
  Channel: ApplicationCommandOptionType.Channel,
  Role: ApplicationCommandOptionType.Role,
  Mentionable: ApplicationCommandOptionType.Mentionable,
  Attachment: ApplicationCommandOptionType.Attachment,
} as const

export type SlashCommandOptionTypeIdentifier = (typeof slashCommandOptionTypeIdentifiers)[number]

declare const integerLabel: unique symbol

/**
 * An alias of the number type, represents the integer,
 * option when used as a slash command argument,
 */
export type integer = number & { [integerLabel]: never }

/** A Discord mentionable option resolves to a user, guild member, or role. */
export type Mentionable = NonNullable<CommandInteractionOption['user' | 'member' | 'role']>

export type SlashCommandOptionType
  = | number
    | integer
    | string
    | boolean
    | User
    | Role
    | APIRole
    | GuildMember
    | APIInteractionDataResolvedGuildMember
    | Attachment
    | NonNullable<CommandInteractionOption['channel']>

export interface SlashCommandOptionBase {
  name: string
  description: string
  type: ApplicationCommandOptionType
  required: boolean
  hasAutocomplete: boolean
  nameLocalizations?: LocalizationMap
  descriptionLocalizations?: LocalizationMap
}

export interface SlashCommandIntegerOption extends SlashCommandOptionBase, Omit<IntegerOption, 'name' | 'description'> {
  type: ApplicationCommandOptionType.Integer
}

export interface SlashCommandNumberOption extends SlashCommandOptionBase, Omit<NumberOption, 'name' | 'description'> {
  type: ApplicationCommandOptionType.Number
}

export interface SlashCommandStringOption extends SlashCommandOptionBase, Omit<StringOption, 'name' | 'description'> {
  type: ApplicationCommandOptionType.String
}

export interface SlashCommandBooleanOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.Boolean
}

export interface SlashCommandUserOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.User
}

export interface SlashCommandChannelOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.Channel
}

export interface SlashCommandRoleOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.Role
}

export interface SlashCommandMentionableOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.Mentionable
}

export interface SlashCommandAttachmentOption extends SlashCommandOptionBase {
  type: ApplicationCommandOptionType.Attachment
}

export type SlashCommandOption
  = | SlashCommandIntegerOption
    | SlashCommandNumberOption
    | SlashCommandStringOption
    | SlashCommandBooleanOption
    | SlashCommandUserOption
    | SlashCommandChannelOption
    | SlashCommandRoleOption
    | SlashCommandMentionableOption
    | SlashCommandAttachmentOption

export type SlashCommandCustomReturnHandler
  = (this: DiscordClient, interaction: ChatInputCommandInteraction, client: DiscordClient) => unknown

export type SlashCommandReturnType
  = | void
    | MaybeRef<string>
    | SlashCommandCustomReturnHandler
    | Promise<SlashCommandReturnType>
    | Generator<SlashCommandReturnType>
    | AsyncGenerator<SlashCommandReturnType>

export interface MiddlewareEntry {
  name: string
  fn: import('./runtime/server/utils/defineMiddleware').MiddlewareFn
  options?: Record<string, unknown>
}

export interface SlashCommand {
  name: string
  description: string
  defer?: import('./runtime/acknowledgement').DeferPolicy
  nsfw?: boolean
  /** Middleware names from @middleware JSDoc tags */
  middleware?: string[]
  hasRuntimeMiddleware?: boolean
  /** Interaction contexts where this command is available (Guild=0, BotDM=1, PrivateChannel=2) */
  contexts?: number[]
  defaultMemberPermissions?: string | null
  /** Register to specific guilds instead of globally. `true` = all configured guilds, `string[]` = specific guild IDs */
  guilds?: true | string[]
  nameLocalizations?: LocalizationMap
  descriptionLocalizations?: LocalizationMap
  path: string
  options: (SlashCommandOption & { varname: string })[]
  parents: []
  subcommands: (SlashCommandSubcommand | SlashCommandSubcommandGroup)[]
}

export interface SlashCommandSubcommandGroup extends Omit<SlashCommand, 'subcommands' | 'parents'> {
  parents: [string]
  subcommands: SlashCommandSubcommand[]
}
export interface SlashCommandSubcommand extends Omit<SlashCommand, 'subcommands' | 'parents'> {
  parents: [string] | [string, string]
  subcommands: []
}

export interface SlashCommandRuntime extends Omit<SlashCommand, 'subcommands'> {
  /** if execute is not defined load must be defined */
  load?: () => Promise<Pick<SlashCommandRuntime, 'execute' | 'optionMacros' | 'middlewareEntries'>>
  execute?: (...args: (SlashCommandOptionType | undefined)[]) => SlashCommandReturnType
  id?: string
  optionMacros?: Record<string, DescribeOptionOptions>
  middlewareEntries?: MiddlewareEntry[]
  subcommands?: (SlashCommandSubcommandRuntime | SlashCommandSubcommandGroupRuntime)[]
}

export interface SlashCommandSubcommandGroupRuntime extends Omit<SlashCommandRuntime, 'subcommands' | 'parents'> {
  parents: [string]
  subcommands?: SlashCommandSubcommandRuntime[]
}
export interface SlashCommandSubcommandRuntime extends Omit<SlashCommandRuntime, 'subcommands' | 'parents'> {
  parents: [string] | [string, string]
  subcommands?: []
}

export interface Listener {
  /** File path */
  path: string
  /** Discord event name (e.g. 'guildMemberAdd') */
  event: string
  /** Whether this listener fires only once */
  once?: boolean
}

export type DashboardRole = 'manage' | 'read'

export interface DashboardAuthorization {
  readonly event: H3Event
  /** Discord identity verified by the hosted dashboard's own OAuth session. */
  readonly userId: string
  readonly requiredAccess: DashboardRole
  /** Without an explicit decision, Discord application ownership and team roles apply. */
  setAccess: (access: DashboardRole | 'forbidden') => void
}

export interface DashboardAuditEntry {
  readonly timestamp: string
  readonly userId: string
  readonly action: 'sync' | 'test' | 'autocomplete' | 'settings'
  readonly status: 'ok' | 'partial' | 'denied' | 'error'
  /** Canonical command path, only after the registry has resolved it. */
  readonly command?: string
}

export type { DiscordLocale } from './runtime/localization'
export type { ActivityLogEntry, DiscordClient, DiscordClientError } from './runtime/server/utils/client'
export type DiscordHealth = ReturnType<DiscordClient['getHealth']>
export type { ContextMenuDefinition } from './runtime/server/utils/defineContextMenu'
export type { DiscordI18nConfig } from './runtime/server/utils/defineDiscordI18n'
export type { ListenerDefinition } from './runtime/server/utils/defineListener'
export type { MiddlewareDefinition, MiddlewareFn, MiddlewareOpts } from './runtime/server/utils/defineMiddleware'
export { MiddlewareError } from './runtime/server/utils/defineMiddleware'
export type { SendHandle, UseTextChannelReturn } from './runtime/server/utils/useTextChannel'
export type { DiscordTranslator } from './runtime/translation'

export interface ContextMenu {
  /** Display name for the context menu */
  name: string
  /** 'user' or 'message' */
  type: 'user' | 'message'
  /** File path */
  path: string
  /** Register to specific guilds */
  guilds?: true | string[]
  /** Middleware names from @middleware JSDoc tags */
  middleware?: string[]
  hasRuntimeMiddleware?: boolean
  nameLocalizations?: LocalizationMap
}

export type DiscordReferenceOptions = {
  page?: boolean
  /** Origin of a separately hosted administrative dashboard, including an HTTP loopback tunnel. */
  dashboardOrigin?: string
  /** Show the admin sign-in link on the reference page. Explicit loopback origins require an opt-in. */
  showAdminLink?: boolean
} & (
  | { access: 'public' | 'private' | 'authenticated' }
  | { access: 'members', guilds?: string[] }
)

export interface DiscordReferenceOption {
  name: string
  description: string
  displayName?: string
  displayDescription?: string
  type: 'string' | 'integer' | 'number' | 'boolean' | 'user' | 'channel' | 'role' | 'mentionable' | 'attachment'
  required: boolean
  hasAutocomplete: boolean
  choices?: { name: string, value: string | number, displayName?: string }[]
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
}

export interface DiscordCommandReference {
  /** Locales with translations on entries visible to this reader. */
  availableLocales?: DiscordLocale[]
  /** Requested localization; names, descriptions and values retain their canonical meaning. */
  locale?: DiscordLocale
  commands: { name: string, description: string, displayName?: string, displayDescription?: string, options: DiscordReferenceOption[] }[]
  menus: { name: string, displayName?: string, type: 'user' | 'message' }[]
}

export interface DashboardCatalog {
  commands: SlashCommand[]
  menus: ContextMenu[]
  listeners: Listener[]
}

export interface NuxtDiscordContext {
  nuxt: import('nuxt/schema').Nuxt
  options: NuxtDiscordOptions
  slashCommands: SlashCommand[]
  contextMenus: ContextMenu[]
  listeners: Listener[]
  resolve: {
    root: import('@nuxt/kit').Resolver['resolve']
    module: import('@nuxt/kit').Resolver['resolve']
  }
  logger: typeof import('./runtime/logger').logger
}
