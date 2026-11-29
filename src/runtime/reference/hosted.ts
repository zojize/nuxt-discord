import { policy } from 'discord/reference'
import { defineEventHandler, getMethod } from 'h3'
import dashboardAuth from '../dashboard/auth'
import { referenceOAuth, referenceRequest } from './access'
import catalog from './catalog'
import document from './document'

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0]!
  if (!referenceRequest(path, getMethod(event), policy))
    return dashboardAuth(event)
  // On the private dashboard these exceptions must always serve the module's
  // own response, even if the consuming app also declares the same route.
  if (path === '/api/discord/reference')
    return catalog(event)
  if (path === '/commands')
    return document(event)
  return referenceOAuth(event, policy)
})
