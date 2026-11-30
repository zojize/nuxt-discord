import type { PropType } from 'vue'
import type { DiscordReferenceOption } from '../../../types'
import type { DiscordLocale } from '../../localization'
import { defineComponent, h } from 'vue'

type Option = Omit<DiscordReferenceOption, 'type'> & { type: number | DiscordReferenceOption['type'] }

const types = {
  string: ['str', 'primary'],
  integer: ['int', 'info'],
  number: ['num', 'info'],
  boolean: ['bool', 'success'],
  user: ['user', 'secondary'],
  channel: ['chan', 'warning'],
  role: ['role', 'secondary'],
  mentionable: ['@', 'secondary'],
  attachment: ['file', 'neutral'],
} as const
const discordTypes: Partial<Record<number, keyof typeof types>> = {
  3: 'string',
  4: 'integer',
  5: 'boolean',
  6: 'user',
  7: 'channel',
  8: 'role',
  9: 'mentionable',
  10: 'number',
  11: 'attachment',
}

function optionChip(option: Option, locale?: DiscordLocale) {
  const type = typeof option.type === 'number' ? discordTypes[option.type] : option.type
  const [label, color] = type ? types[type] : ['?', 'neutral']
  const limits = [
    [option.min, '>=', 'Minimum'],
    [option.max, '<=', 'Maximum'],
    [option.minLength, 'len>=', 'Minimum length'],
    [option.maxLength, 'len<=', 'Maximum length'],
  ] as const

  return h('details', { key: option.name, class: 'nd-option' }, [
    h('summary', [
      h('span', { class: 'nd-option-name', lang: option.displayName !== option.name ? locale : undefined }, option.displayName ?? option.name),
      h('span', { class: option.required ? 'nd-visually-hidden' : 'nd-optional' }, option.required ? 'Required' : 'Optional'),
      h('span', { class: ['nd-badge', 'nd-type', `nd-${color}`], title: type }, label),
      ...limits.filter(([value]) => value !== undefined).map(([value, prefix, title]) =>
        h('span', { class: 'nd-badge', title: `${title} ${value}` }, `${prefix}${value}`)),
      option.choices?.length ? h('span', { class: 'nd-badge' }, `${option.choices.length} ${option.choices.length === 1 ? 'choice' : 'choices'}`) : null,
      option.hasAutocomplete && h('span', { class: 'nd-badge nd-auto', title: 'Autocomplete' }, 'auto'),
    ]),
    h('div', { class: 'nd-option-detail' }, [
      h('p', { lang: option.displayDescription !== option.description ? locale : undefined }, option.displayDescription ?? option.description),
      option.choices?.length
        ? h('ul', { 'class': 'nd-choice-list', 'role': 'list', 'aria-label': 'Choices' }, option.choices.map(choice =>
            h('li', { dir: 'auto', lang: choice.displayName !== choice.name ? locale : undefined }, choice.displayName ?? choice.name)))
        : null,
    ]),
  ])
}

export default defineComponent({
  name: 'DiscordCommandCard',
  props: {
    command: { type: Object as PropType<{ name: string, description: string, displayName?: string, displayDescription?: string, options: Option[] }>, required: true },
    anchor: String,
    locale: String as PropType<DiscordLocale>,
  },
  setup(props, { slots }) {
    return () => {
      const command = props.command
      const name = h('code', { lang: command.displayName !== command.name ? props.locale : undefined }, `/${command.displayName ?? command.name}`)
      return h('article', { id: props.anchor, class: 'nd-command-card' }, [
        h('div', { class: 'nd-card-header' }, [
          h('div', { class: 'nd-card-intro' }, [
            h('div', { class: 'nd-card-title' }, [
              h('h2', props.anchor ? [h('a', { href: `#${encodeURIComponent(props.anchor)}` }, [name])] : [name]),
              slots.badges?.(),
            ]),
            h('p', { class: 'nd-description', lang: command.displayDescription !== command.description ? props.locale : undefined }, command.displayDescription ?? command.description),
          ]),
          slots.meta?.(),
        ]),
        command.options.length ? h('div', { class: 'nd-card-options' }, command.options.map(option => optionChip(option, props.locale))) : null,
        slots.footer && h('div', { class: 'nd-card-footer' }, slots.footer()),
      ])
    }
  },
})
