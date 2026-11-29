import { defineComponent, h } from 'vue'

export default defineComponent({
  name: 'DiscordCommandsHeading',
  props: {
    title: { type: String, default: 'Slash Commands' },
    count: { type: Number, required: true },
  },
  setup(props, { slots }) {
    return () => h('div', { class: 'nd-commands-heading' }, [
      h('div', [
        h('h1', props.title),
        h('p', `${props.count} ${props.count === 1 ? 'command' : 'commands'}`),
      ]),
      slots.default?.(),
    ])
  },
})
