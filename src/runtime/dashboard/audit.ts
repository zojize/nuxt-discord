import type { H3Event } from 'h3'
import type { DashboardAuditEntry } from '../../types'
import { createError } from 'h3'
import { useNitroApp } from 'nitropack/runtime'
import { logger } from '../logger'

type Action = DashboardAuditEntry['action']
// H3 may forward event.context to internal fetches. Permission belongs to this request only.
const managers = new WeakMap<H3Event, string>()

export function identifyManager(event: H3Event, userId: string) {
  managers.set(event, userId)
}

interface Outcome {
  status: DashboardAuditEntry['status']
  command?: string
}

const actionPaths = new Map<string, Action>([
  ['/api/discord/slash-command/register', 'sync'],
  ['/api/discord/slash-command/test', 'test'],
  ['/api/discord/slash-command/autocomplete', 'autocomplete'],
])

async function record(userId: string, action: Action, { status, command }: Outcome) {
  const entry: DashboardAuditEntry = Object.freeze({
    timestamp: new Date().toISOString(),
    userId,
    action,
    status,
    ...command && { command },
  })
  logger.log('Dashboard audit', JSON.stringify(entry))
  try {
    await useNitroApp().hooks.callHook('discord:dashboard:audit', entry)
  }
  catch {
    // A failing observer must never cause a completed operation to be retried.
    logger.error('Dashboard audit hook failed.')
  }
}

export async function auditRejectedAction(userId: string, path: string, status: 'denied' | 'error') {
  const action = actionPaths.get(path)
  if (action)
    await record(userId, action, { status })
}

export async function auditDashboardAction<T>(event: H3Event, action: Action, run: (outcome: Outcome) => Promise<T>) {
  const userId = managers.get(event)
  const outcome: Outcome = { status: 'error' }
  if (!userId) {
    if (import.meta.dev && action !== 'settings')
      return run(outcome)
    throw createError({ statusCode: 403, statusMessage: 'Dashboard management access required.' })
  }
  try {
    return await run(outcome)
  }
  finally {
    await record(userId, action, outcome)
  }
}
