import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDiscordSession } from '../src/runtime/dashboard/oauth'
import { dashboardAccessFor } from '../src/runtime/dashboard/permissions'
import { authorizeReference, memberAccessFor, referenceOAuth, referenceRequest } from '../src/runtime/reference/access'

vi.mock('../src/runtime/dashboard/oauth', async (load) => {
  const original = await load<typeof import('../src/runtime/dashboard/oauth')>()
  return { ...original, getDiscordSession: vi.fn() }
})
vi.mock('../src/runtime/dashboard/permissions', () => ({ dashboardAccessFor: vi.fn() }))
const url = 'https://reference.example'
const memberId = '200000000000000000'
const memberPolicy = { access: 'members' as const, guilds: ['21', '22'] }
const provider = vi.fn<typeof fetch>()

function request(path: string, policy: Parameters<typeof authorizeReference>[1], method = 'GET', host = 'reference.example') {
  const handle = toWebHandler(createApp().use(defineEventHandler(async (event) => {
    if (path.startsWith('/__discord-reference/'))
      return referenceOAuth(event, policy)
    const denial = await authorizeReference(event, policy, path.split('?')[0] === '/commands')
    return denial ?? { commands: [] }
  })))
  return handle(new Request(url + path, { method, headers: { host, ...method === 'POST' && { origin: url } } }))
}

describe('standalone command reference access', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('DISCORD_REFERENCE_ORIGIN', url)
    vi.stubEnv('DISCORD_CLIENT_ID', '123')
    vi.stubEnv('DISCORD_TOKEN', 'test-token')
    vi.stubGlobal('fetch', provider)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('exempts only the enabled document, read API, and scoped OAuth routes from the dashboard', () => {
    for (const path of ['/commands', '/api/discord/reference']) {
      expect(referenceRequest(path, 'GET', memberPolicy)).toBe(true)
      expect(referenceRequest(path, 'HEAD', memberPolicy)).toBe(true)
      expect(referenceRequest(path, 'POST', memberPolicy)).toBe(false)
    }
    for (const path of ['/commands/', '/commands/_payload.json', '/_nuxt/shared.js', '/discord', '/api/discord/reference/', '/api/discord/catalog', '/api/discord/activity', '/api/discord/slash-command/test', '/__discord-auth/session'])
      expect(referenceRequest(path, 'GET', memberPolicy)).toBe(false)
    expect(referenceRequest('/commands', 'GET', { access: 'public', page: false })).toBe(false)
    expect(referenceRequest('/__discord-reference/login', 'GET', { access: 'public' })).toBe(false)
    expect(referenceRequest('/__discord-reference/logout', 'GET', memberPolicy)).toBe(false)
    expect(referenceRequest('/__discord-reference/logout', 'POST', memberPolicy)).toBe(true)
  })

  it('serves public metadata without credentials or a live gateway', async () => {
    vi.stubEnv('DISCORD_TOKEN', '')
    const response = await request('/api/discord/reference', { access: 'public' })
    expect(response.status).toBe(200)
    expect(provider).not.toHaveBeenCalled()
    expect(getDiscordSession).not.toHaveBeenCalled()
  })

  it('keeps the selected language across private sign-in and sign-out', async () => {
    const response = await request('/commands?locale=ja', { access: 'private' })
    expect(response.status).toBe(401)
    expect(await response.text()).toContain('href="/__discord-reference/login?locale=ja"')
    const signout = await request('/__discord-reference/logout?locale=ja', { access: 'private' }, 'POST')
    expect(signout.headers.get('location')).toBe('/commands?locale=ja')
    expect((await request('/api/discord/reference?locale=ja', { access: 'private' })).status).toBe(401)
  })

  it('requires a reference session for the document and API and confines OAuth to the configured origin', async () => {
    expect((await request('/api/discord/reference', memberPolicy)).status).toBe(401)
    const page = await request('/commands', memberPolicy)
    expect(page.status).toBe(401)
    expect(await page.text()).toContain('/__discord-reference/login')
    expect((await request('/__discord-reference/login', memberPolicy, 'GET', 'attacker.example')).status).toBe(403)
    const login = await request('/__discord-reference/login', memberPolicy)
    expect(new URL(login.headers.get('location')!).searchParams.get('redirect_uri')).toBe(`${url}/__discord-reference/callback`)
    expect(login.headers.get('set-cookie')).toMatch(/__Host-nuxt_discord_reference_login=/)
    expect(login.headers.get('cache-control')).toContain('no-store')
    expect(getDiscordSession).toHaveBeenCalledWith(expect.anything(), new URL(url), 'reference')
  })

  it('accepts local custom page return paths and rejects outside or ambiguous destinations', async () => {
    const policy = { access: 'authenticated' as const, page: false }
    expect((await request('/__discord-reference/login?returnTo=%2Fhelp%2Fcommands', policy)).status).toBe(303)
    for (const path of ['//outside.example', '/a/../private', '/%2foutside.example', '/a\\b', 'https://outside.example', '/%'])
      expect((await request(`/__discord-reference/login?returnTo=${encodeURIComponent(path)}`, policy)).status).toBe(400)
  })

  it('uses app ownership or team access in private mode', async () => {
    vi.mocked(getDiscordSession).mockReturnValue({ userId: memberId, origin: url, audience: 'reference' })
    vi.mocked(dashboardAccessFor).mockResolvedValue('forbidden')
    expect((await request('/api/discord/reference', { access: 'private' })).status).toBe(403)
    vi.mocked(dashboardAccessFor).mockResolvedValue('read')
    expect((await request('/api/discord/reference', { access: 'private' })).status).toBe(200)
    expect(dashboardAccessFor).toHaveBeenCalledWith(memberId, 'GET', '/__discord-auth/session')
    expect(provider).not.toHaveBeenCalled()
  })

  it('admits a verified outsider only to the authenticated audience without requiring the bot token', async () => {
    vi.mocked(getDiscordSession).mockReturnValue({ userId: memberId, origin: url, audience: 'reference' })
    vi.stubEnv('DISCORD_TOKEN', '')
    expect((await request('/api/discord/reference', { access: 'authenticated' })).status).toBe(200)
    expect(provider).not.toHaveBeenCalled()
    expect(dashboardAccessFor).not.toHaveBeenCalled()
    vi.stubEnv('DISCORD_TOKEN', 'test-token')
    expect((await request('/api/discord/reference', { access: 'members' })).status).toBe(403)
  })

  it('rechecks shared membership on every read after login', async () => {
    vi.mocked(getDiscordSession).mockReturnValue({ userId: memberId, origin: url, audience: 'reference', guilds: ['22'] })
    provider.mockResolvedValueOnce(Response.json({ user: { id: memberId } })).mockResolvedValueOnce(new Response(null, { status: 404 }))
    expect((await request('/api/discord/reference', { access: 'members' })).status).toBe(200)
    expect((await request('/api/discord/reference', { access: 'members' })).status).toBe(403)
    const lookup = `https://discord.com/api/v10/guilds/22/members/${memberId}`
    expect(provider.mock.calls.map(([path]) => path)).toEqual([lookup, lookup])
  })

  it('does not use a stale guild cache while a gateway shard is reconnecting', async () => {
    const key = Symbol.for('discord-client')
    Reflect.set(globalThis, key, {
      isReady: () => false,
      internalClient: { isReady: () => true, user: { id: '123' }, guilds: { cache: new Map() } },
    })
    try {
      const response = await request('/__discord-reference/login', { access: 'members' })
      expect(response.status).toBe(503)
      expect(response.headers.get('location')).toBeNull()
    }
    finally {
      Reflect.deleteProperty(globalThis, key)
    }
  })

  it('bounds an entire membership check when Discord slows down', async () => {
    let now = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    try {
      provider.mockImplementation(async () => {
        now += 5001
        return new Response(null, { status: 503 })
      })
      expect(await memberAccessFor(memberId, ['21', '22', '23'])).toBe('unavailable')
      expect(provider).toHaveBeenCalledTimes(1)
    }
    finally {
      clock.mockRestore()
    }
  })

  it('rejects a token belonging to a different Discord bot before checking membership', async () => {
    vi.mocked(getDiscordSession).mockReturnValue({ userId: memberId, origin: url, audience: 'reference' })
    vi.stubEnv('DISCORD_TOKEN', 'wrong-test-token')
    provider.mockResolvedValueOnce(Response.json({ id: '999', bot: true }))
    expect((await request('/api/discord/reference', memberPolicy)).status).toBe(503)
    expect(provider).toHaveBeenCalledTimes(1)
  })

  it('requires membership in a configured server and fails closed on provider errors', async () => {
    vi.mocked(getDiscordSession).mockReturnValue({ userId: memberId, origin: url, audience: 'reference' })
    provider.mockResolvedValueOnce(Response.json({ id: '123', bot: true }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ user: { id: memberId } }))
    expect((await request('/api/discord/reference', memberPolicy)).status).toBe(200)
    expect(provider.mock.calls.map(([input]) => input)).toEqual(['https://discord.com/api/v10/users/@me', ...memberPolicy.guilds.map(id => `https://discord.com/api/v10/guilds/${id}/members/${memberId}`)])
    provider.mockResolvedValue(new Response(null, { status: 404 }))
    expect((await request('/api/discord/reference', memberPolicy)).status).toBe(403)
    provider.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect((await request('/api/discord/reference', memberPolicy)).status).toBe(503)
    expect(dashboardAccessFor).not.toHaveBeenCalled()
  })
})
