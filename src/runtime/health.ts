import { defineEventHandler, getMethod, setResponseHeader, setResponseStatus } from 'h3'
import { activeClient } from './activeClient'

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0]
  if (path !== '/__discord-health/live' && path !== '/__discord-health/ready')
    return
  const method = getMethod(event)
  if ((method !== 'GET' && method !== 'HEAD') || event.node.req.url?.split('?')[0]?.includes('%'))
    return

  const ok = path === '/__discord-health/live' || activeClient()?.isReady() === true
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseStatus(event, ok ? 200 : 503)
  return { ok }
})
