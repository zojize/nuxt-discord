import type { PropType } from 'vue'
import { defineComponent, h } from 'vue'
import ProjectLogo from './ProjectLogo'

interface NavigationItem {
  label: string
  href: string
  active?: boolean
}

export default defineComponent({
  name: 'DiscordDashboardHeader',
  props: {
    home: { type: String, required: true },
    items: { type: Array as PropType<NavigationItem[]>, required: true },
    hosted: Boolean,
  },
  setup(props, { slots }) {
    function navigation(mobile: boolean) {
      return h('nav', { 'class': mobile ? 'nd-mobile-nav' : 'nd-desktop-nav', 'aria-label': 'Dashboard' }, props.items.map((item) => {
        const attrs = { 'href': item.href, 'aria-current': item.active ? 'page' as const : undefined }
        return slots.link?.({ attrs, label: item.label }) ?? h('a', attrs, item.label)
      }))
    }

    return () => h('header', { class: ['nd-header', { 'nd-header-hosted': props.hosted }] }, [
      h('a', { class: 'nd-skip', href: '#discord-main' }, 'Skip to content'),
      h('div', { class: 'nd-header-row' }, [
        h('div', { class: 'nd-header-start' }, [
          h('a', { class: 'nd-brand', href: props.home }, [
            h(ProjectLogo, { 'width': 32, 'height': 32, 'aria-hidden': 'true' }),
            h('span', 'nuxt-discord'),
          ]),
          navigation(false),
        ]),
        h('div', { class: 'nd-header-actions' }, slots.default?.()),
      ]),
      navigation(true),
    ])
  },
})
