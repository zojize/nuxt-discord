import type { LocalizationMap } from 'discord.js'
import type { ContextMenu } from '../types'
import type { CommandSourceContext } from './collect'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { checkEditedFiles, readGuildTags } from './collect'
import { applyCatalogLocales, readLocalizationTags } from './localizations'
import { parseLiteral } from './macros'
import { readMiddlewareTags } from './middlewareTags'

export default function collectContextMenus(ctx: CommandSourceContext, changed?: ReadonlySet<string>) {
  const contextMenuDir = ctx.resolve.root(ctx.options.dir, 'context-menus')
  const allFiles = globSync(`${contextMenuDir}/**/*.ts`)

  const changes = checkEditedFiles(allFiles, changed)
  const previous = ctx.contextMenus
  ctx.contextMenus = []

  for (const file of allFiles) {
    const checked = changes?.getSourceFile(file)
    const menu = processContextMenuFile(ctx, file, checked)
    if (menu) {
      ctx.contextMenus.push(menu)
    }
    else if (checked && previous.some(entry => entry.path === file)) {
      throw new Error(`Edited context menu has no supported default handler in ${file}`)
    }
  }
  applyCatalogLocales(ctx, 'context-menus')
}

export function processContextMenuFile(ctx: CommandSourceContext, file: string, sourceFile = ts.createSourceFile(file, readFileSync(file, 'utf-8'), ts.ScriptTarget.Latest, true)): ContextMenu | undefined {
  let type: 'user' | 'message' | undefined
  let nameFromDefine: string | undefined
  let hasRuntimeMiddleware = false
  let nameLocalizations: LocalizationMap | undefined

  // Find defineUserContextMenu or defineMessageContextMenu call
  ts.forEachChild(sourceFile, (node) => {
    if (ts.isExportAssignment(node) && ts.isCallExpression(node.expression)) {
      const call = node.expression
      if (ts.isIdentifier(call.expression)) {
        const fnName = call.expression.escapedText as string
        if (fnName === 'defineUserContextMenu') {
          type = 'user'
        }
        else if (fnName === 'defineMessageContextMenu') {
          type = 'message'
        }

        // Check if first arg is a string literal (the name)
        if (type && call.arguments.length > 0) {
          const firstArg = call.arguments[0]!
          const second = call.arguments[1]
          const options = call.arguments[2] ?? (!ts.isStringLiteralLike(firstArg) ? second : undefined)
          if (options) {
            // Unknown spreads or computed options might contain middleware. Keep those menus private.
            hasRuntimeMiddleware = !ts.isObjectLiteralExpression(options) || options.properties.some(prop =>
              !ts.isPropertyAssignment(prop) || !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) || prop.name.text !== 'nameLocalizations',
            )
            if (ts.isObjectLiteralExpression(options))
              nameLocalizations = parseLiteral<{ nameLocalizations?: LocalizationMap }>(options).nameLocalizations
          }
          if (ts.isStringLiteral(firstArg)) {
            nameFromDefine = firstArg.text
          }
        }
      }
    }
  })

  if (!type) {
    ctx.logger.warn(`No defineUserContextMenu or defineMessageContextMenu call found in ${file}`)
    return
  }

  // Name priority: define('Name') > @name JSDoc > filename
  let name = nameFromDefine

  if (!name) {
    // Check JSDoc @name tag
    const jsDocName = getJSDocTag(sourceFile, 'name')
    if (jsDocName) {
      name = jsDocName
    }
  }

  if (!name) {
    // Fallback to filename (strip .ts)
    name = path.basename(file, '.ts')
  }

  // Parse @middleware JSDoc tags
  const middleware = readMiddlewareTags(sourceFile)

  const definition = sourceFile.statements.find(ts.isExportAssignment)!
  const guilds = readGuildTags(ts.getJSDocTags(definition))
  const inline = readLocalizationTags(ctx, ts.getJSDocTags(definition), file)
  if (inline.descriptionLocalizations)
    throw new Error(`${file}: Discord context menus only support translated names`)
  const translations = inline.nameLocalizations || nameLocalizations ? { ...inline.nameLocalizations, ...nameLocalizations } : undefined
  return { name, type, path: file, ...(translations && { nameLocalizations: translations }), ...(hasRuntimeMiddleware ? { hasRuntimeMiddleware: true } : {}), ...(guilds && { guilds }), ...(middleware.length > 0 ? { middleware } : {}) }
}

function getJSDocTag(sourceFile: ts.SourceFile, tagName: string): string | undefined {
  let result: string | undefined
  ts.forEachChild(sourceFile, (node) => {
    if (ts.isExportAssignment(node)) {
      const tags = ts.getJSDocTags(node)
      for (const tag of tags) {
        if (tag.tagName.escapedText === tagName && tag.comment && !tag.comment.toString().startsWith('.')) {
          result = tag.comment.toString().trim()
        }
      }
      // Also check parent for JSDoc on arrow functions
      if (!result) {
        const comments = ts.getJSDocCommentsAndTags(node)
        for (const doc of comments) {
          if (ts.isJSDoc(doc) && doc.tags) {
            for (const tag of doc.tags) {
              if (tag.tagName.escapedText === tagName && tag.comment && !tag.comment.toString().startsWith('.')) {
                result = tag.comment.toString().trim()
              }
            }
          }
        }
      }
    }
  })
  return result
}
