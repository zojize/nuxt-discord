import type { H3Event } from 'h3'
import type { DashboardRole } from '../../types'
import type { DashboardAccess } from './permissions'
import { useNitroApp } from 'nitropack/runtime'
import { dashboardAccessFor, isReadRequest } from './permissions'

type Decision = DashboardRole | 'forbidden'

export async function authorizeDashboard(event: H3Event, userId: string, path: string): Promise<DashboardAccess> {
  const requiredAccess = isReadRequest(event.method, path) ? 'read' : 'manage'
  let decision: Decision | undefined
  try {
    await useNitroApp().hooks.callHook('discord:dashboard:authorize', {
      event,
      userId,
      requiredAccess,
      setAccess(access) {
        // A later plugin cannot undo a restriction from an earlier plugin.
        if (access !== 'read' && access !== 'manage')
          decision = 'forbidden'
        else if (decision === undefined || decision === 'manage')
          decision = access
      },
    })
  }
  catch {
    return 'unavailable'
  }
  if (decision === undefined)
    return dashboardAccessFor(userId, event.method, path)
  if (decision === 'read' && requiredAccess === 'manage')
    return 'forbidden'
  return decision
}
