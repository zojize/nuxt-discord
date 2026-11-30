import type { DiscordCommandReference } from '../src/types'
import { expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import CommandCard from '../src/runtime/client/components/CommandCard'
import ReferenceContent from '../src/runtime/client/components/ReferenceContent'

const command = {
  name: '遊戲 投骰子',
  description: 'Roll a die',
  options: [{
    name: 'sides',
    description: 'Number of sides',
    type: 'integer',
    required: false,
    hasAutocomplete: false,
    min: 1,
    choices: [{ name: 'Six', value: 6 }, { name: '十二', value: 12 }],
  }],
} satisfies DiscordCommandReference['commands'][number]

it('renders identical options from public reference types and Discord dashboard types', async () => {
  const publicCard = await renderToString(h(CommandCard, { command }))
  const dashboardCard = await renderToString(h(CommandCard, {
    command: { ...command, options: [{ ...command.options[0]!, type: 4 }] },
  }))
  expect(dashboardCard).toBe(publicCard)
  expect(publicCard).toMatch(/<summary>[\s\S]*?sides[\s\S]*?int[\s\S]*?<\/summary>/)
  expect(publicCard).toContain('Number of sides')
  expect(publicCard).toMatch(/<summary>[\s\S]*?Optional[\s\S]*?2 choices[\s\S]*?<\/summary>/)
  expect(publicCard).toContain('<ul class="nd-choice-list" role="list" aria-label="Choices"><li dir="auto">Six</li><li dir="auto">十二</li></ul>')
  const detail = publicCard.split('</summary>')[1]!
  expect(detail).not.toMatch(/Optional|integer/)
})

it('keeps Unicode subcommand links and scoped command footers when embedded', async () => {
  const html = await renderToString(h(ReferenceContent, { catalog: { commands: [command], menus: [] }, title: 'Bot commands' }, {
    'default': () => h('p', 'Choose a command'),
    'command-footer': ({ command }: { command: DiscordCommandReference['commands'][number] }) => h('a', { href: '#example' }, `Example for /${command.name}`),
  }))
  expect(html).toContain('<h1>Bot commands</h1>')
  expect(html).toContain('Choose a command')
  expect(html).toContain('id="command-遊戲/投骰子"')
  expect(html).toContain(`href="#${encodeURIComponent('command-遊戲/投骰子')}"`)
  expect(html).toContain('Example for /遊戲 投骰子')
  expect(html).not.toContain('nuxt-discord')
})

it('switches languages without scripts and keeps canonical command anchors', async () => {
  const catalog = {
    locale: 'ja',
    availableLocales: ['ja'],
    commands: [{ ...command, displayName: 'ゲーム さいころ', displayDescription: 'さいころを振る', options: [{
      ...command.options[0]!,
      displayName: '面',
      displayDescription: '面の数',
      choices: [{ name: 'Six', displayName: '六', value: 6 }],
    }] }],
    menus: [{ type: 'user', name: 'Info', displayName: '情報' }],
  } satisfies DiscordCommandReference
  const html = await renderToString(h(ReferenceContent, { catalog, standalone: true }))
  expect(html).toContain('Command language')
  expect(html).toContain('href="?locale=ja"')
  expect(html).toContain('id="command-遊戲/投骰子"')
  for (const label of ['/ゲーム さいころ', 'さいころを振る', '面の数', '六', '情報'])
    expect(html).toContain(label)
  expect(html).not.toContain('<script')
})
