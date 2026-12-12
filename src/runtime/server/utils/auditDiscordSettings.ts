import type { H3Event } from 'h3'
import { createError } from 'h3'
import { auditDashboardAction } from '../../dashboard/audit'

/** Run an application settings save as the current hosted dashboard manager. */
export function auditDiscordSettings<T>(event: H3Event, save: () => Promise<T>) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(event.method))
    throw createError({ statusCode: 405, statusMessage: 'A settings update requires a write request.' })
  return auditDashboardAction(event, 'settings', async (outcome) => {
    const result = await save()
    outcome.status = 'ok'
    return result
  })
}
