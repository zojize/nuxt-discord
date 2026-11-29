import type { PropType } from 'vue'
import type { DiscordCommandReference, DiscordReferenceOption } from '../../../types'
import { defineComponent, h } from 'vue'

function commandId(name: string) {
  return `command-${name.replaceAll(' ', '/')}`
}

function optionRow(option: DiscordReferenceOption) {
  const limits = []
  if (option.min !== undefined)
    limits.push(`Minimum ${option.min}`)
  if (option.max !== undefined)
    limits.push(`Maximum ${option.max}`)
  if (option.minLength !== undefined)
    limits.push(`Minimum length ${option.minLength}`)
  if (option.maxLength !== undefined)
    limits.push(`Maximum length ${option.maxLength}`)
  if (option.hasAutocomplete)
    limits.push('Autocomplete')

  return h('div', { key: option.name, class: 'ref-option' }, [
    h('dt', [
      h('code', option.name),
      ' ',
      h('small', `${option.type} · ${option.required ? 'Required' : 'Optional'}`),
    ]),
    h('dd', [
      option.description,
      limits.length ? h('span', { class: 'ref-meta' }, limits.join(' · ')) : null,
      option.choices?.length
        ? h('span', { class: 'ref-meta' }, `Choices · ${option.choices.map(choice => choice.name).join(', ')}`)
        : null,
    ]),
  ])
}

export default defineComponent({
  name: 'DiscordReferenceContent',
  props: {
    catalog: { type: Object as PropType<DiscordCommandReference>, required: true },
    title: { type: String, default: 'Command reference' },
  },
  setup(props, { slots }) {
    function navigation() {
      const links = props.catalog.commands.map(cmd =>
        h('li', { key: cmd.name }, [h('a', { href: `#${encodeURIComponent(commandId(cmd.name))}` }, [h('code', `/${cmd.name}`)])]),
      )
      if (props.catalog.menus.length)
        links.push(h('li', { key: 'context-menus-link' }, [h('a', { href: '#context-menus' }, 'Context menus')]))
      return h('nav', { 'class': 'ref-nav', 'aria-label': 'On this page' }, [h('p', 'On this page'), h('ul', links)])
    }

    function commandSection(cmd: DiscordCommandReference['commands'][number]) {
      return h('section', { key: cmd.name, class: 'ref-command' }, [
        h('h3', { id: commandId(cmd.name) }, [h('code', `/${cmd.name}`)]),
        h('p', cmd.description),
        cmd.options.length ? h('dl', cmd.options.map(optionRow)) : null,
        slots['command-footer']?.({ command: cmd }),
      ])
    }

    function menuSection() {
      return h('section', [
        h('h2', { id: 'context-menus' }, 'Context menus'),
        h('dl', props.catalog.menus.map(menu => h('div', { key: `${menu.type}:${menu.name}`, class: 'ref-option' }, [
          h('dt', menu.name),
          h('dd', `Open the Apps menu on a ${menu.type}.`),
        ]))),
      ])
    }

    return () => h('article', { class: 'discord-reference' }, [
      h('header', { class: 'ref-header' }, [h('h1', props.title), slots.default?.()]),
      props.catalog.commands.length || props.catalog.menus.length
        ? h('div', { class: 'ref-layout' }, [
            navigation(),
            h('div', { class: 'ref-content' }, [
              props.catalog.commands.length
                ? h('section', [h('h2', 'Slash commands'), ...props.catalog.commands.map(commandSection)])
                : null,
              props.catalog.menus.length ? menuSection() : null,
            ]),
          ])
        : h('p', 'No commands or context menus are listed.'),
    ])
  },
})
