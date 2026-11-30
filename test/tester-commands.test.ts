import type { TesterCommand } from '../src/runtime/client/testerCommands'
import { expect, it } from 'vitest'
import { exactTesterCommand, findTesterRegistration, matchTesterCommands, selectedSuggestionLabel, testerCommandRows, testerGroupQuery, testerPickerItems } from '../src/runtime/client/testerCommands'

const search: TesterCommand = {
  name: 'search',
  description: 'Search',
  path: '/search.ts',
  nameLocalizations: { ja: '検索' },
  options: [{
    name: 'kind',
    description: 'Kind',
    required: true,
    type: 3,
    nameLocalizations: { ja: '種類' },
    choices: [{ name: 'Books', name_localizations: { ja: '本' }, value: 'books' }],
  }],
}

it('keeps the canonical path, field and choice value when a translated group changes language', () => {
  const group = { ...search, name: 'tools', nameLocalizations: { ja: 'ツール' }, subcommands: [search] }
  const registrations = [{ ...group, commandGuildId: null }, { ...group, commandGuildId: '123' }]
  const ja = testerCommandRows(registrations, 'ja')
  const en = testerCommandRows(registrations, 'en-US')
  const jaCommands = testerPickerItems(ja.filter(row => !row.subcommands?.length))
  const enCommands = testerPickerItems(en.filter(row => !row.subcommands?.length))
  const query = '/ツール sea'
  expect(matchTesterCommands(jaCommands, query, ja[0])).toEqual([jaCommands[0]])
  const switched = testerGroupQuery(query, '/ツール ', '/tools ')
  expect(matchTesterCommands(enCommands, switched, en[0])).toEqual([enCommands[0]])
  expect(testerGroupQuery('/ツール sea', '/ツール ', '/tools ')).toBe('/tools sea')
  expect(testerGroupQuery('/different', '/ツール ', '/tools ')).toBe('/different')
  expect(ja[1]).toMatchObject({
    name: 'tools search',
    displayName: 'ツール 検索',
    options: [{ name: 'kind', displayName: '種類', choices: [{ value: 'books', displayName: '本' }] }],
  })
  expect(en[1]).toMatchObject({ name: 'tools search', options: [{ name: 'kind', choices: [{ value: 'books', displayName: 'Books' }] }] })
})

it('disambiguates identical translated paths across and within scopes and accepts either exact keyboard spelling', () => {
  const rows = testerCommandRows([
    { ...search, commandGuildId: null },
    { ...search, name: 'find', commandGuildId: '123' },
    { ...search, name: 'lookup', commandGuildId: '123' },
  ], 'ja')
  const items = testerPickerItems(rows)
  expect(items.map(item => [item.name, item.scopeLabel])).toEqual([
    ['/検索', 'Global'],
    ['/検索', 'Server 123 (/find)'],
    ['/検索', 'Server 123 (/lookup)'],
  ])
  expect(exactTesterCommand(items, 1, '/検索')).toBe(items[1])
  expect(exactTesterCommand(items, 1, '/search')).toBe(items[0])
  expect(exactTesterCommand(items, 0, '/look')).toBeUndefined()
})

it('preserves a bare guild draft across a diff refresh without switching to another definition or guild', () => {
  const first = { ...search, commandGuildId: '123' }
  const second = { ...search, commandGuildId: '456' }
  expect(findTesterRegistration([first], search)).toBe(first)
  const production = { ...first, path: '/srv/bot/discord/commands/search.ts' }
  expect(findTesterRegistration([production], { ...search, path: 'discord/commands/search.ts' })).toBe(production)
  expect(findTesterRegistration([first, second], search)).toMatchObject({ name: 'search', commandGuildId: undefined })
  expect(findTesterRegistration([search], first)).toMatchObject({ commandGuildId: '123' })
  expect(findTesterRegistration([second], first)).toBeUndefined()
  expect(findTesterRegistration([{ ...first, path: '/other.ts' }], search)).toBeUndefined()
  expect(findTesterRegistration([{ ...search, commandGuildId: null }], search)).toBeUndefined()
})

it('refreshes selected autocomplete labels after a language change and keeps locale-specific callback text with its locale', () => {
  const response = { name: 'こんにちは', value: 'greet' }
  expect(selectedSuggestionLabel(response, 'ja', 'ja')).toBe('こんにちは')
  expect(selectedSuggestionLabel(response, 'ja', 'fr')).toBe('greet')
  const localized = { name: 'Hello', value: 4, nameLocalizations: { ja: 'こんにちは', fr: 'Bonjour' } }
  expect(selectedSuggestionLabel(localized, 'ja', 'fr')).toBe('Bonjour')
  expect(selectedSuggestionLabel(localized, 'ja', 'de')).toBe('Hello')
})
