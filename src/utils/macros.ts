import type { DescribeCommandOptions } from '../runtime/server/utils/describeCommand'
import type { SlashCommand, SlashCommandOption } from '../types'
import type { CommandSourceContext } from './collect'
import ts from 'typescript'

export const macros = {
  describeCommand(ctx, node, command) {
    if (node.arguments.length === 0 || !ts.isObjectLiteralExpression(node.arguments[0]!)) {
      ctx.logger.warn('describeCommand macro requires a object literal as the first argument')
      return
    }

    const describeCommandOptions = ['name', 'description', 'defer', 'nameLocalizations', 'descriptionLocalizations']
    const isValidOption = (key: string): key is keyof DescribeCommandOptions =>
      describeCommandOptions.includes(key)

    const options: DescribeCommandOptions = {}
    const fields = parseLiteral<DescribeCommandOptions>(node.arguments[0])
    for (const key of Object.keys(fields)) {
      if (!isValidOption(key)) {
        ctx.logger.warn(`Unknown describeCommand option: ${key}`)
        continue
      }
      Object.assign(options, { [key]: fields[key] })
    }

    if (options.name && !options.name.length) {
      ctx.logger.warn('describeCommand: name is empty')
    }
    else {
      command.name = options.name ?? command.name
    }

    command.description = options.description ?? command.description
    for (const key of ['nameLocalizations', 'descriptionLocalizations'] as const) {
      if (options[key])
        command[key] = { ...command[key], ...options[key] }
    }
    if (options.defer !== undefined) {
      if (!['public', 'private', 'manual'].includes(options.defer))
        throw new Error(`Invalid describeCommand defer policy in ${command.path}`)
      command.defer = options.defer
    }
  },
  describeOption(ctx, node, command) {
    if (node.arguments.length !== 2) {
      ctx.logger.warn('describeOption macro requires exactly 2 arguments')
      return
    }

    if (!ts.isIdentifier(node.arguments[0]!)) {
      ctx.logger.warn('describeOption macro requires the first argument to be the option parameter')
      return
    }

    if (!ts.isObjectLiteralExpression(node.arguments[1]!)) {
      ctx.logger.warn('describeOption macro requires the second argument to be an object literal')
      return
    }

    const name = node.arguments[0].escapedText as string
    const option = command.options?.find(opt => opt.varname === name)
    if (!option) {
      ctx.logger.warn(`describeOption: option with name "${name}" not found in command "${command.name}"`)
      return
    }

    const macroOptions = parseLiteral<Partial<Omit<SlashCommandOption, 'type' | 'required'>>>(node.arguments[1])
    const validOptionKeys = ['name', 'description', 'min', 'max', 'minLength', 'maxLength', 'choices', 'nameLocalizations', 'descriptionLocalizations']
    const isValidOptionKey = (key: string): key is keyof typeof macroOptions => validOptionKeys.includes(key)

    // this might be undefined due to the limitations of parseLiteral, just remove it and set hasAutocomplete directly
    Reflect.deleteProperty(macroOptions, 'autocomplete')
    option.hasAutocomplete = node.arguments[1].properties.some(prop =>
      (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop) || ts.isMethodDeclaration(prop))
      && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) && prop.name.text === 'autocomplete',
    )

    if ('choices' in macroOptions && Array.isArray(macroOptions.choices)) {
      for (const choice of macroOptions.choices) {
        if (choice && Object.hasOwn(choice, 'nameLocalizations')) {
          choice.name_localizations = { ...choice.name_localizations, ...choice.nameLocalizations }
          delete choice.nameLocalizations
        }
      }
    }

    for (const key in macroOptions) {
      if (!isValidOptionKey(key)) {
        ctx.logger.warn(`describeOption: unknown option key "${key}" for option "${name}" in command "${command.name}"`)
        continue
      }
      const value = macroOptions[key]
      if (value === undefined || value === null) {
        ctx.logger.warn(`describeOption: option "${name}" in command "${command.name}" has undefined or null value for key "${key}"`)
        continue
      }
      // TODO: remove this type assertion, I don't know how else to type this
      (option[key] as typeof value) = value
    }
  },
  useMiddleware(_ctx, _node, command) {
    command.hasRuntimeMiddleware = true
    command.middleware ??= []
    // The actual middleware references are preserved in the transform step.
    // Here we just record the presence for metadata purposes.
  },
} satisfies Record<string, (ctx: CommandSourceContext, node: ts.CallExpression, command: Partial<SlashCommand>) => void>

export function parseLiteral<T = unknown>(node: ts.Node): T
export function parseLiteral(node: ts.Node): unknown {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }
  else if (ts.isNumericLiteral(node)) {
    return Number.parseFloat(node.text)
  }
  else if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.MinusToken) {
      return -(parseLiteral(node.operand) as number)
    }
    else if (node.operator === ts.SyntaxKind.PlusToken) {
      return parseLiteral(node.operand)
    }
    else if (node.operator === ts.SyntaxKind.TildeToken) {
      return ~(parseLiteral(node.operand) as number)
    }
    else if (node.operator === ts.SyntaxKind.ExclamationToken) {
      return !(parseLiteral(node.operand) as boolean)
    }
    else {
      return undefined
    }
  }
  else if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
    return node.kind === ts.SyntaxKind.TrueKeyword
  }
  else if (node.kind === ts.SyntaxKind.NullKeyword) {
    return null
  }
  else if (node.kind === ts.SyntaxKind.UndefinedKeyword) {
    return undefined
  }
  else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node)) {
    return parseLiteral(node.expression)
  }
  else if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map(parseLiteral)
  }
  else if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(node.properties.flatMap((prop) => {
      if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop))
        return []
      if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name))
        return []
      const key = prop.name.text
      if (['nameLocalizations', 'descriptionLocalizations', 'name_localizations'].includes(key)) {
        const value = ts.isPropertyAssignment(prop) ? prop.initializer : undefined
        return [[key, parseLocaleLiteral(value, key, prop.getSourceFile().fileName)]]
      }
      return ts.isPropertyAssignment(prop) ? [[key, parseLiteral(prop.initializer)]] : []
    }))
  }

  return undefined
}

function parseLocaleLiteral(value: ts.Expression | undefined, field: string, file: string): unknown {
  if (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value) || ts.isTypeAssertionExpression(value)))
    return parseLocaleLiteral(value.expression, field, file)
  if (value?.kind === ts.SyntaxKind.NullKeyword)
    return null
  if (value && ts.isObjectLiteralExpression(value) && value.properties.every(prop =>
    ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)),
  )) {
    return parseLiteral(value)
  }
  throw new Error(`${file}: ${field} requires a literal locale map. Use discord/locales for an external catalog.`)
}
