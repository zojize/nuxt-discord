import type { SimulationRequest } from '../../../utils/simulateInteraction'
import { defineEventHandler, readBody } from 'h3'
import { auditDashboardAction } from '../../../../dashboard/audit'
import { simulateInteraction } from '../../../utils/simulateInteraction'
import { useDiscordClient } from '../../../utils/useDiscordClient'

export default defineEventHandler(event => auditDashboardAction(event, 'test', async (outcome) => {
  const body = await readBody<SimulationRequest>(event)
  if (!body?.name)
    return { ok: false, command: '', error: 'Missing command name' }

  const { ok, error, replies, notices, status, command } = await simulateInteraction(useDiscordClient(), body)
  outcome.status = status
  outcome.command = command
  return {
    ok,
    error,
    command: body.name,
    replies,
    notices,
    response: replies[0]?.content,
    responses: replies.map(message => message.content),
    ephemeral: replies[0]?.ephemeral ?? false,
  }
}))
