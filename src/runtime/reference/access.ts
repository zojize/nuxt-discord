import type { H3Event } from 'h3'
import type { DiscordReferenceOptions } from '../../types'
import process from 'node:process'
import { createError, getMethod, getQuery, setResponseHeaders, setResponseStatus } from 'h3'
import { getDiscordSession, handleDashboardOAuth } from '../dashboard/oauth'
import { acceptsOrigin } from '../dashboard/origin'
import { dashboardAccessFor } from '../dashboard/permissions'
import { renderReferenceAccessPage } from '../dashboard/signin'
import { configuredOrigin } from '../dashboard/urls'
import { isDiscordLocale } from '../localization'
import { useDiscordClient } from '../server/utils/useDiscordClient'

const authPaths = ['/__discord-reference/login', '/__discord-reference/callback', '/__discord-reference/logout']

export function referenceRequest(path: string, method: string, options: DiscordReferenceOptions) {
  if (method === 'GET' || method === 'HEAD') {
    if (path === '/api/discord/reference' || (options.page !== false && path === '/commands'))
      return true
    if (method === 'GET' && options.access !== 'public' && authPaths.slice(0, 2).includes(path))
      return true
  }
  return method === 'POST' && options.access !== 'public' && path === authPaths[2]
}

function referenceHeaders(event: H3Event) {
  setResponseHeaders(event, {
    'cache-control': 'private, no-store',
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  })
}

function signInConfig(event: H3Event, policy: DiscordReferenceOptions) {
  const url = configuredOrigin(process.env.DISCORD_REFERENCE_ORIGIN ?? process.env.DISCORD_DASHBOARD_ORIGIN)
  const clientId = process.env.DISCORD_CLIENT_ID
  if (!url || !clientId || !/^[1-9]\d{0,19}$/.test(clientId) || (policy.access !== 'authenticated' && !process.env.DISCORD_TOKEN))
    throw createError({ statusCode: 503, statusMessage: 'Command reference sign-in is not configured.' })
  if (!acceptsOrigin(event, url))
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  return { url, clientId }
}

let verifiedBot: { token: string, clientId: string } | undefined

async function botIdentityMatches(clientId: string, token: string) {
  if (verifiedBot?.token === token && verifiedBot.clientId === clientId)
    return true
  try {
    const response = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bot ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const user = response.ok && await response.json()
    if (user?.id === clientId && user.bot === true) {
      verifiedBot = { token, clientId }
      return true
    }
  }
  catch {
    // Verify again when Discord is available.
  }
  return false
}

export async function memberAccessFor(userId: string, guilds: string[]) {
  let unavailable = false
  const deadline = Date.now() + 5000
  for (const guild of guilds) {
    const remaining = deadline - Date.now()
    if (remaining <= 0)
      return 'unavailable'
    try {
      const response = await fetch(`https://discord.com/api/v10/guilds/${guild}/members/${userId}`, {
        headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(remaining),
      })
      if (response.status === 404)
        continue
      if (response.ok && (await response.json())?.user?.id === userId)
        return 'read'
    }
    catch {
      // Provider errors may include the request headers.
    }
    unavailable = true
  }
  return unavailable ? 'unavailable' : 'forbidden'
}

export async function authorizeReference(event: H3Event, policy: DiscordReferenceOptions, document = false) {
  referenceHeaders(event)
  if (policy.access === 'public')
    return
  const { url, clientId } = signInConfig(event, policy)
  const session = getDiscordSession(event, url, 'reference')
  let access: 'anonymous' | 'manage' | 'read' | 'unavailable' | 'forbidden' = 'anonymous'
  if (session) {
    if (policy.access === 'private') {
      access = await dashboardAccessFor(session.userId, 'GET', '/__discord-auth/session')
    }
    else if (policy.access === 'members') {
      // In shared-server discovery the gateway's own user ID was checked at
      // sign-in. An explicit guild list can be used without a gateway.
      access = policy.guilds && !await botIdentityMatches(clientId, process.env.DISCORD_TOKEN!)
        ? 'unavailable'
        : await memberAccessFor(session.userId, policy.guilds ?? session.guilds ?? [])
    }
    else {
      access = 'read'
    }
  }
  if (access === 'unavailable')
    throw createError({ statusCode: 503, statusMessage: 'Discord access verification is temporarily unavailable.' })
  if (access === 'anonymous' || access === 'forbidden') {
    const status = access === 'anonymous' ? 401 : 403
    if (document) {
      setResponseStatus(event, status)
      const { locale } = getQuery(event)
      return renderReferenceAccessPage(status, isDiscordLocale(locale) ? locale : undefined)
    }
    throw createError({ statusCode: status, statusMessage: access === 'anonymous' ? 'Sign in to the command reference.' : 'Forbidden' })
  }
}

function returnPath(value: unknown, origin: URL, fallback: string) {
  if (value === undefined)
    return fallback
  // Only local page paths are destinations. Encoded separators, traversal,
  // schemes and protocol-relative URLs must never become redirect targets.
  let path = ''
  if (typeof value === 'string' && value.length <= 2048 && !/%(?:2f|5c|25)/i.test(value)) {
    try {
      path = decodeURIComponent(value)
    }
    catch {
      // Malformed URL escapes use the same error response as invalid paths.
    }
  }
  if (!/^\/[\p{L}\p{N}._~/-]*$/u.test(path) || path.includes('//') || path.split('/').some(part => part === '.' || part === '..'))
    throw createError({ statusCode: 400, statusMessage: 'Invalid return path.' })
  return new URL(path, origin).pathname
}

export function referenceOAuth(event: H3Event, policy: DiscordReferenceOptions) {
  referenceHeaders(event)
  const path = event.path.split('?')[0]!
  if (!referenceRequest(path, getMethod(event), policy) || !authPaths.includes(path))
    throw createError({ statusCode: 404 })
  const { url, clientId } = signInConfig(event, policy)
  let sharedGuilds: ((ids: string[]) => string[]) | undefined
  if (policy.access === 'members' && !policy.guilds && !path.endsWith('/logout')) {
    let client
    try {
      client = useDiscordClient().internalClient
    }
    catch {
      // A metadata-only build can also use an explicit list of guilds.
    }
    if (!client?.isReady() || client.user.id !== clientId)
      throw createError({ statusCode: 503, statusMessage: 'The bot is unavailable for shared server verification.' })
    const guilds = client.guilds.cache
    sharedGuilds = ids => ids.filter(id => guilds.has(id))
  }
  const { locale, returnTo } = getQuery(event)
  const landing = returnPath(returnTo, url, policy.page === false ? '/' : '/commands')
  return handleDashboardOAuth(event, url, clientId, {
    audience: 'reference',
    landing: isDiscordLocale(locale) ? `${landing}?locale=${locale}` : landing,
    sharedGuilds,
  })
}
