import type { NuxtDiscordContext } from '../src/types'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { planRegistrations } from '../src/runtime/registration'
import collectContextMenus, { processContextMenuFile } from '../src/utils/collectContextMenus'

function createMockContext(contextMenuDir: string): NuxtDiscordContext {
  return {
    nuxt: {} as any,
    options: { dir: 'discord' } as any,
    slashCommands: [],
    contextMenus: [],
    listeners: [],
    resolve: {
      root: (...parts: string[]) => path.resolve(contextMenuDir, '..', '..', ...parts),
      module: vi.fn() as any,
    },
    logger: {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as any,
  }
}

function writeFile(dir: string, filename: string, content: string): string {
  const filePath = path.join(dir, filename)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
  return filePath
}

describe('context menus', () => {
  let tmpDir: string
  let contextMenuDir: string
  let ctx: NuxtDiscordContext

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-discord-ctxmenu-'))
    contextMenuDir = path.join(tmpDir, 'discord', 'context-menus')
    fs.mkdirSync(contextMenuDir, { recursive: true })
    ctx = createMockContext(contextMenuDir)
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('reads configured and explicit guild scopes from the exported menu', () => {
    const make = (tags: string) => processContextMenuFile(ctx, writeFile(contextMenuDir, 'scoped.ts', `
/**
 * ${tags}
 */
export default defineUserContextMenu('Inspect', () => {})
`))
    expect(make('@guild')?.guilds).toBe(true)
    expect(make('@guild 111\n * @guild 222')?.guilds).toEqual(['111', '222'])
    expect(make('Inspect a user')?.guilds).toBeUndefined()
  })

  describe('name from define function', () => {
    it('should get name from defineUserContextMenu first arg', () => {
      const file = writeFile(contextMenuDir, 'info.ts', `
export default defineUserContextMenu('User Info', async (i) => { await i.reply('hi') })
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeDefined()
      expect(menu!.name).toBe('User Info')
      expect(menu!.type).toBe('user')
    })

    it('should get name from defineMessageContextMenu first arg', () => {
      const file = writeFile(contextMenuDir, 'save.ts', `
export default defineMessageContextMenu('Save Message', async (i) => { await i.reply('saved') })
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeDefined()
      expect(menu!.name).toBe('Save Message')
      expect(menu!.type).toBe('message')
    })
  })

  describe('name from JSDoc', () => {
    it('should get name from @name JSDoc tag', () => {
      const file = writeFile(contextMenuDir, 'report.ts', `
/**
 * @name Report User
 */
export default defineUserContextMenu(async (i) => { await i.reply('reported') })
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeDefined()
      expect(menu!.name).toBe('Report User')
      expect(menu!.type).toBe('user')
    })

    it('should prefer define name over JSDoc name', () => {
      const file = writeFile(contextMenuDir, 'test.ts', `
/**
 * @name JSDoc Name
 */
export default defineUserContextMenu('Define Name', async (i) => { await i.reply('hi') })
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeDefined()
      expect(menu!.name).toBe('Define Name')
    })
  })

  describe('name from filename', () => {
    it('should fall back to filename when no name in define or JSDoc', () => {
      const file = writeFile(contextMenuDir, 'bookmark.ts', `
export default defineMessageContextMenu(async (i) => { await i.reply('ok') })
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeDefined()
      expect(menu!.name).toBe('bookmark')
      expect(menu!.type).toBe('message')
    })
  })

  describe('type detection', () => {
    it('should detect user type from defineUserContextMenu', () => {
      const file = writeFile(contextMenuDir, 'a.ts', `
export default defineUserContextMenu(async () => {})
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu!.type).toBe('user')
    })

    it('should detect message type from defineMessageContextMenu', () => {
      const file = writeFile(contextMenuDir, 'b.ts', `
export default defineMessageContextMenu(async () => {})
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu!.type).toBe('message')
    })
  })

  describe('error handling', () => {
    it('should warn and skip files without define call', () => {
      const file = writeFile(contextMenuDir, 'bad.ts', `
export default () => {}
`)
      const menu = processContextMenuFile(ctx, file)
      expect(menu).toBeUndefined()
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('No defineUserContextMenu or defineMessageContextMenu'),
      )
    })
  })

  describe('collectContextMenus', () => {
    it('should collect all context menus from directory', () => {
      writeFile(contextMenuDir, 'a.ts', `export default defineUserContextMenu('A', async () => {})`)
      writeFile(contextMenuDir, 'b.ts', `export default defineMessageContextMenu('B', async () => {})`)
      writeFile(contextMenuDir, 'c.ts', `export default defineUserContextMenu(async () => {})`)

      collectContextMenus(ctx)

      expect(ctx.contextMenus).toHaveLength(3)
      expect(ctx.contextMenus.find(m => m.name === 'A')!.type).toBe('user')
      expect(ctx.contextMenus.find(m => m.name === 'B')!.type).toBe('message')
      expect(ctx.contextMenus.find(m => m.name === 'c')!.type).toBe('user')
    })

    it('registers names by source and preserves middleware visibility when using localized menu options', () => {
      writeFile(contextMenuDir, 'person.ts', `/** @name.es-419 Ver */
export default defineUserContextMenu('Inspect', () => {}, { nameLocalizations: { ja: '表示' } })`)
      writeFile(contextMenuDir, 'message.ts', `export default defineMessageContextMenu('Inspect', () => {}, { middleware: [ownerOnly], nameLocalizations: { ja: '検査' } })`)
      writeFile(path.join(tmpDir, 'discord/locales'), 'ja.json', JSON.stringify({ 'context-menus/person': { name: '調べる' } }))
      collectContextMenus(ctx)
      const menus = ctx.contextMenus
      expect(menus.find(menu => menu.type === 'user')?.hasRuntimeMiddleware).toBeUndefined()
      expect(menus.find(menu => menu.type === 'message')?.hasRuntimeMiddleware).toBe(true)
      const plan = planRegistrations([], menus.map(menu => ({ ...menu, execute: () => {} })), [])
      expect(plan.scopes.get('global')?.map(row => row.body)).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'Inspect', type: 2, name_localizations: { 'ja': '調べる', 'es-419': 'Ver' } }),
        expect.objectContaining({ name: 'Inspect', type: 3, name_localizations: { ja: '検査' } }),
      ]))
    })

    it('should handle empty directory', () => {
      collectContextMenus(ctx)
      expect(ctx.contextMenus).toHaveLength(0)
    })
  })
})
