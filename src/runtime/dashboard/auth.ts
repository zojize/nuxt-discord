import type { H3Event } from 'h3'
import process from 'node:process'
import { defineEventHandler, getMethod, getRequestHeader, setResponseHeader, setResponseHeaders, setResponseStatus } from 'h3'
import { getDashboardUserId, handleDashboardOAuth } from './oauth'
import { acceptsOrigin, configuredOrigin } from './origin'
import { dashboardAccessFor } from './permissions'
import { renderAccessDeniedPage, renderSignInPage } from './signin'

function rejectAccess(event: H3Event, status: 401 | 403, path: string) {
  setResponseStatus(event, status)
  if ((path === '/' || path === '/discord' || path.startsWith('/discord/'))
    && getMethod(event) === 'GET' && getRequestHeader(event, 'accept')?.includes('text/html')) {
    setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
    setResponseHeader(event, 'content-security-policy', 'default-src \'none\'; style-src \'unsafe-inline\'; form-action \'self\'; base-uri \'none\'; frame-ancestors \'none\'')
    return status === 401 ? renderSignInPage() : renderAccessDeniedPage()
  }
  return status === 401 ? 'Sign in to the dashboard.' : 'Forbidden'
}

export default defineEventHandler(async (event) => {
  setResponseHeaders(event, {
    'cache-control': 'private, no-store',
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
  })

  const url = configuredOrigin(process.env.DISCORD_DASHBOARD_ORIGIN)
  const clientId = process.env.DISCORD_CLIENT_ID
  if (!url || !clientId || !/^\d+$/.test(clientId) || !process.env.DISCORD_TOKEN) {
    setResponseStatus(event, 503)
    return 'Dashboard access is not configured.'
  }

  const method = getMethod(event)
  const path = event.path.split('?')[0]!
  if (!acceptsOrigin(event, url)) {
    setResponseStatus(event, 403)
    return 'Forbidden'
  }

  if (['/__discord-auth/login', '/__discord-auth/callback', '/__discord-auth/logout'].includes(path))
    return handleDashboardOAuth(event, url, clientId)

  const userId = getDashboardUserId(event, url)
  if (!userId)
    return rejectAccess(event, 401, path)
  const access = await dashboardAccessFor(userId, method, path)
  if (access === 'unavailable') {
    setResponseStatus(event, 503)
    return 'Discord access verification is temporarily unavailable.'
  }
  if (access === 'forbidden')
    return rejectAccess(event, 403, path)
  if (path === '/__discord-auth/session') {
    if (method === 'GET' || method === 'HEAD')
      return { access }
    setResponseHeader(event, 'allow', 'GET, HEAD')
    setResponseStatus(event, 405)
    return 'Method not allowed'
  }
})
