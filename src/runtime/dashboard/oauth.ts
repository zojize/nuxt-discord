import type { H3Event } from 'h3'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import process from 'node:process'
import { deleteCookie, getCookie, getMethod, getQuery, setCookie, setResponseHeader, setResponseStatus } from 'h3'

type Audience = 'dashboard' | 'reference'
const loginSeconds = 10 * 60
const sessionSeconds = 8 * 60 * 60
const capacity = 1024
const tokenPattern = /^[\w-]{43}$/
const snowflakePattern = /^[1-9]\d{0,19}$/

function opaqueToken() {
  return randomBytes(32).toString('base64url')
}

function digest(value: string) {
  return createHash('sha256').update(value).digest()
}

// Fixed lifetimes keep insertion order equal to expiry order.
class ExpiringTokens<T> {
  private entries = new Map<string, { expires: number, value: T }>()

  issue(value: T, seconds: number) {
    const now = Date.now()
    for (const [key, entry] of this.entries) {
      if (entry.expires > now && this.entries.size < capacity)
        break
      this.entries.delete(key)
    }
    const token = opaqueToken()
    this.entries.set(digest(token).toString('hex'), { expires: now + seconds * 1000, value })
    return token
  }

  get(token?: string) {
    if (!token || !tokenPattern.test(token))
      return
    const key = digest(token).toString('hex')
    const entry = this.entries.get(key)
    if (entry && entry.expires > Date.now())
      return entry.value
    this.entries.delete(key)
  }

  revoke(token?: string) {
    if (token && tokenPattern.test(token))
      this.entries.delete(digest(token).toString('hex'))
  }
}

interface OAuthOptions {
  audience: Audience
  landing: string
  sharedGuilds?: (guildIds: string[]) => string[]
}

interface Login { state: string, verifier: string, origin: string, clientId: string, landing: string }
interface Session { userId: string, origin: string, audience: Audience, guilds?: string[] }

function tokenStores() {
  return { logins: new ExpiringTokens<Login>(), sessions: new ExpiringTokens<Session>() }
}

// Reference readers and dashboard administrators have independent session budgets.
const audiences = { dashboard: tokenStores(), reference: tokenStores() }

function cookies(origin: URL, audience: Audience) {
  const secure = origin.protocol === 'https:'
  const prefix = `${secure ? '__Host-' : ''}nuxt_discord_${audience === 'reference' ? 'reference_' : ''}`
  return {
    session: `${prefix}session`,
    login: `${prefix}login`,
    options: { httpOnly: true, secure, sameSite: 'lax', path: '/' } as const,
  }
}

export function getDiscordSession(event: H3Event, origin: URL, audience: Audience) {
  const session = audiences[audience].sessions.get(getCookie(event, cookies(origin, audience).session))
  return session?.origin === origin.origin && session.audience === audience ? session : undefined
}

export function getDashboardUserId(event: H3Event, origin: URL) {
  return getDiscordSession(event, origin, 'dashboard')?.userId
}

function redirect(event: H3Event, location: string) {
  setResponseStatus(event, 303)
  setResponseHeader(event, 'location', location)
  return ''
}

function reject(event: H3Event, status: number, message: string) {
  setResponseStatus(event, status)
  return message
}

async function identifyUser(clientId: string, redirectUri: string, verifier: string, code: string, sharedGuilds?: OAuthOptions['sharedGuilds']) {
  const secret = process.env.DISCORD_CLIENT_SECRET
  const headers = new Headers()
  const body = new URLSearchParams({ grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: verifier, code })
  if (secret)
    headers.set('authorization', `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`)
  else
    body.set('client_id', clientId)

  const exchange = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers,
    body,
  })
  if (!exchange.ok)
    return
  const token = await exchange.json()
  if (typeof token.access_token !== 'string' || !token.access_token || token.token_type?.toLowerCase() !== 'bearer')
    return
  const response = await fetch('https://discord.com/api/v10/users/@me', {
    headers: { authorization: `Bearer ${token.access_token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok)
    return
  const user = await response.json()
  if (typeof user.id !== 'string' || !snowflakePattern.test(user.id) || user.bot)
    return
  if (!sharedGuilds)
    return { userId: user.id as string }

  // Discord returns up to 200 guilds, the maximum for a human account.
  const guildResponse = await fetch('https://discord.com/api/v10/users/@me/guilds?limit=200', {
    headers: { authorization: `Bearer ${token.access_token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!guildResponse.ok)
    return
  const guilds = await guildResponse.json()
  if (!Array.isArray(guilds) || guilds.length > 200 || !guilds.every(guild => typeof guild?.id === 'string' && snowflakePattern.test(guild.id)))
    return
  return { userId: user.id as string, guilds: sharedGuilds(guilds.map(guild => guild.id)) }
}

export async function handleDashboardOAuth(event: H3Event, origin: URL, clientId: string, options: OAuthOptions = { audience: 'dashboard', landing: '/discord' }) {
  const { audience, landing, sharedGuilds } = options
  const { logins, sessions } = audiences[audience]
  const prefix = audience === 'reference' ? '/__discord-reference' : '/__discord-auth'
  const loginPath = `${prefix}/login`
  const callbackPath = `${prefix}/callback`
  const logoutPath = `${prefix}/logout`
  const path = event.path.split('?')[0]
  if (path !== loginPath && path !== callbackPath && path !== logoutPath)
    return
  const method = path === logoutPath ? 'POST' : 'GET'
  if (getMethod(event) !== method) {
    setResponseHeader(event, 'allow', method)
    return reject(event, 405, 'Method not allowed.')
  }
  const cookie = cookies(origin, audience)
  const browserToken = getCookie(event, cookie.login)
  if (path === logoutPath) {
    sessions.revoke(getCookie(event, cookie.session))
    logins.revoke(browserToken)
    deleteCookie(event, cookie.session, cookie.options)
    deleteCookie(event, cookie.login, cookie.options)
    return redirect(event, landing)
  }
  if (!snowflakePattern.test(clientId))
    return reject(event, 503, 'Discord sign-in is not configured.')

  const redirectUri = new URL(callbackPath, origin).href
  if (path === loginPath) {
    const verifier = opaqueToken()
    const state = opaqueToken()
    logins.revoke(browserToken)
    const token = logins.issue({ state, verifier, origin: origin.origin, clientId, landing }, loginSeconds)
    setCookie(event, cookie.login, token, { ...cookie.options, maxAge: loginSeconds })
    const authorize = new URL('https://discord.com/oauth2/authorize')
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope: sharedGuilds ? 'identify guilds' : 'identify',
      prompt: 'consent',
      redirect_uri: redirectUri,
      state,
      code_challenge_method: 'S256',
      code_challenge: digest(verifier).toString('base64url'),
    }).toString()
    return redirect(event, authorize.href)
  }

  const login = logins.get(browserToken)
  const { state, code, error, iss } = getQuery(event)
  if (!login || login.origin !== origin.origin || login.clientId !== clientId
    || typeof state !== 'string' || !tokenPattern.test(state) || !timingSafeEqual(digest(state), digest(login.state))) {
    return reject(event, 400, 'Discord sign-in expired or could not be verified.')
  }

  // Consume before the asynchronous exchange, including when Discord declines consent.
  logins.revoke(browserToken)
  deleteCookie(event, cookie.login, cookie.options)
  if (error !== undefined || typeof code !== 'string' || !code || (iss !== undefined && iss !== 'https://discord.com'))
    return reject(event, 400, 'Discord sign-in was not completed.')
  try {
    const identity = await identifyUser(clientId, redirectUri, login.verifier, code, sharedGuilds)
    if (identity) {
      sessions.revoke(getCookie(event, cookie.session))
      const token = sessions.issue({ ...identity, origin: origin.origin, audience }, sessionSeconds)
      setCookie(event, cookie.session, token, { ...cookie.options, maxAge: sessionSeconds })
      return redirect(event, login.landing)
    }
  }
  catch {
    // Provider errors can contain the authorization code or access token.
  }
  return reject(event, 502, 'Discord could not verify your sign-in.')
}
