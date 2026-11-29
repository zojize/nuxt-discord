import type { H3Event } from 'h3'
import { getMethod, getRequestHeader } from 'h3'

export function configuredOrigin(origin?: string) {
  const url = origin && URL.canParse(origin) ? new URL(origin) : undefined
  if (!url || url.origin !== origin)
    return
  if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    return url
}

export function acceptsOrigin(event: H3Event, url: URL) {
  const method = getMethod(event)
  const requestOrigin = getRequestHeader(event, 'origin')
  const write = !['GET', 'HEAD'].includes(method)
  const navigation = getRequestHeader(event, 'sec-fetch-mode') === 'navigate'
    && getRequestHeader(event, 'sec-fetch-dest') === 'document'
  return !(getRequestHeader(event, 'host')?.toLowerCase() !== url.host
    || (getRequestHeader(event, 'sec-fetch-site') === 'cross-site' && (write || !navigation))
    || ((write || requestOrigin !== undefined) && requestOrigin !== url.origin))
}
