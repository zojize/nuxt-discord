import type { LocalizationMap, MessageContextMenuCommandInteraction, UserContextMenuCommandInteraction } from 'discord.js'

interface MenuOptions {
  middleware?: import('./defineMiddleware').MiddlewareDefinition[]
  nameLocalizations?: LocalizationMap
}

function menuFields(options?: MenuOptions) {
  return {
    ...(options?.nameLocalizations && { nameLocalizations: options.nameLocalizations }),
    ...(options?.middleware && { middlewareEntries: options.middleware }),
  }
}

export type ContextMenuDefinition = ({
  type: 'user'
  name?: string
  execute: (interaction: UserContextMenuCommandInteraction) => unknown
} | {
  type: 'message'
  name?: string
  execute: (interaction: MessageContextMenuCommandInteraction) => unknown
}) & { nameLocalizations?: LocalizationMap, guilds?: true | string[], middlewareEntries?: MenuOptions['middleware'] }

/**
 * Define a user context menu command (right-click on a user).
 *
 * @example
 * // Name from first argument
 * export default defineUserContextMenu('User Info', async (interaction) => {
 *   await interaction.reply(interaction.targetUser.tag)
 * })
 *
 * @example
 * // Name from @name JSDoc tag or filename
 * export default defineUserContextMenu(async (interaction) => {
 *   await interaction.reply(interaction.targetUser.tag)
 * })
 */
export function defineUserContextMenu(handler: (interaction: UserContextMenuCommandInteraction) => unknown, options?: MenuOptions): ContextMenuDefinition
export function defineUserContextMenu(name: string, handler: (interaction: UserContextMenuCommandInteraction) => unknown, options?: MenuOptions): ContextMenuDefinition
export function defineUserContextMenu(
  nameOrHandler: string | ((interaction: UserContextMenuCommandInteraction) => unknown),
  handlerOrOptions?: MenuOptions | ((interaction: UserContextMenuCommandInteraction) => unknown),
  options?: MenuOptions,
): ContextMenuDefinition {
  if (typeof nameOrHandler === 'string' && typeof handlerOrOptions === 'function')
    return { type: 'user', name: nameOrHandler, execute: handlerOrOptions, ...menuFields(options) }
  if (typeof nameOrHandler === 'function' && typeof handlerOrOptions !== 'function')
    return { type: 'user', execute: nameOrHandler, ...menuFields(handlerOrOptions) }
  throw new TypeError('Expected a user context menu handler')
}

/**
 * Define a message context menu command (right-click on a message).
 *
 * @example
 * // Name from first argument
 * export default defineMessageContextMenu('Bookmark', async (interaction) => {
 *   await interaction.reply(interaction.targetMessage.url)
 * })
 *
 * @example
 * // Name from @name JSDoc tag or filename
 * export default defineMessageContextMenu(async (interaction) => {
 *   await interaction.reply(interaction.targetMessage.url)
 * })
 */
export function defineMessageContextMenu(handler: (interaction: MessageContextMenuCommandInteraction) => unknown, options?: MenuOptions): ContextMenuDefinition
export function defineMessageContextMenu(name: string, handler: (interaction: MessageContextMenuCommandInteraction) => unknown, options?: MenuOptions): ContextMenuDefinition
export function defineMessageContextMenu(
  nameOrHandler: string | ((interaction: MessageContextMenuCommandInteraction) => unknown),
  handlerOrOptions?: MenuOptions | ((interaction: MessageContextMenuCommandInteraction) => unknown),
  options?: MenuOptions,
): ContextMenuDefinition {
  if (typeof nameOrHandler === 'string' && typeof handlerOrOptions === 'function')
    return { type: 'message', name: nameOrHandler, execute: handlerOrOptions, ...menuFields(options) }
  if (typeof nameOrHandler === 'function' && typeof handlerOrOptions !== 'function')
    return { type: 'message', execute: nameOrHandler, ...menuFields(handlerOrOptions) }
  throw new TypeError('Expected a message context menu handler')
}
