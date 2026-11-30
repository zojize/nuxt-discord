import type { PropType } from 'vue'
import type { DiscordCommandReference } from '../../../types'
import { defineComponent, h } from 'vue'
import { discordLocaleName } from '../../localization'
import CommandCard from './CommandCard'
import CommandsHeading from './CommandsHeading'
import DashboardHeader from './DashboardHeader'

export default defineComponent({
  name: 'DiscordReferenceContent',
  props: {
    catalog: { type: Object as PropType<DiscordCommandReference>, required: true },
    title: String,
    standalone: Boolean,
  },
  setup(props, { slots }) {
    function commandCard(command: DiscordCommandReference['commands'][number]) {
      const footer = slots['command-footer']
      return h(CommandCard, { key: command.name, command, anchor: `command-${command.name.replaceAll(' ', '/')}`, locale: props.catalog.locale }, footer && { footer: () => footer({ command }) })
    }

    function menuSection() {
      return h('section', { class: 'nd-menus', id: 'context-menus' }, [
        h('h2', 'Context Menus'),
        h('dl', props.catalog.menus.map(menu => h('div', { key: `${menu.type}:${menu.name}`, class: 'nd-command-card nd-menu' }, [
          h('dt', { lang: menu.displayName !== menu.name ? props.catalog.locale : undefined }, menu.displayName ?? menu.name),
          h('dd', `Open the Apps menu on a ${menu.type}.`),
        ]))),
      ])
    }

    return () => {
      const { catalog, standalone } = props
      const items = [{ label: 'Commands', href: '#discord-main', active: true }]
      if (catalog.menus.length)
        items.push({ label: 'Context Menus', href: '#context-menus', active: false })

      const languages = catalog.availableLocales ?? []
      const languageMenu = standalone && languages.length > 0
        ? () => h('details', { class: 'nd-languages' }, [
            h('summary', ['Command language', catalog.locale && h('span', { lang: catalog.locale }, ` (${discordLocaleName(catalog.locale)})`)]),
            h('nav', { 'aria-label': 'Command language' }, [
              h('a', { 'href': '/commands', 'aria-current': !catalog.locale ? 'page' : undefined }, 'Default'),
              ...[...new Set([...languages, ...catalog.locale ? [catalog.locale] : []])].sort().map(lang =>
                h('a', { 'href': `?locale=${lang}`, 'lang': lang, 'aria-current': lang === catalog.locale ? 'page' : undefined }, discordLocaleName(lang))),
            ]),
          ])
        : undefined

      const content = [
        h(CommandsHeading, { title: props.title ?? (standalone ? 'Slash Commands' : 'Command reference'), count: catalog.commands.length }, languageMenu),
        !standalone && slots.default?.(),
        h('hr', { class: 'nd-divider' }),
        ...catalog.commands.map(commandCard),
        !catalog.commands.length && h('p', { class: 'nd-empty' }, 'No commands yet'),
        catalog.menus.length ? menuSection() : null,
      ]

      return standalone
        ? h('div', { class: 'nd-reference-page' }, [
            h(DashboardHeader, { home: '#discord-main', items }, { default: () => [slots['admin-entry']?.(), slots.default?.()] }),
            h('main', { id: 'discord-main', class: 'discord-reference', tabindex: -1 }, content),
          ])
        : h('article', { class: 'discord-reference' }, content)
    }
  },
})
