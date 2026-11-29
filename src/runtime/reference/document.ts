import { getCatalog, policy, styles } from 'discord/reference'
import { createError, defineEventHandler, setResponseHeaders } from 'h3'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import ReferenceContent from '../client/components/ReferenceContent'
import { authorizeReference } from './access'

export default defineEventHandler(async (event) => {
  if (policy.page === false || event.path.split('?')[0] !== '/commands')
    throw createError({ statusCode: 404 })
  setResponseHeaders(event, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': 'default-src \'none\'; style-src \'unsafe-inline\'; form-action \'self\'; base-uri \'none\'; frame-ancestors \'none\'',
  })
  const denied = await authorizeReference(event, policy, true)
  if (denied)
    return denied
  const slots = policy.access === 'public'
    ? undefined
    : {
        default: () => h('form', { method: 'post', action: '/__discord-reference/logout' }, h('button', { type: 'submit' }, 'Sign out')),
      }
  const body = await renderToString(h(ReferenceContent, { catalog: await getCatalog() }, slots))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Command reference</title><style>${styles}</style></head><body><main>${body}</main></body></html>`
})
