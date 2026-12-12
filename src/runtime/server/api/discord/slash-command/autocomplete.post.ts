import type { SimulationRequest } from '../../../utils/simulateInteraction'
import { createError, defineEventHandler, readBody } from 'h3'
import { auditDashboardAction } from '../../../../dashboard/audit'
import { simulateInteraction } from '../../../utils/simulateInteraction'
import { useDiscordClient } from '../../../utils/useDiscordClient'

export default defineEventHandler(event => auditDashboardAction(event, 'autocomplete', async (outcome) => {
  const body = await readBody<Omit<SimulationRequest, 'name'> & { command: string, option: string, value: string }>(event)
  if (!body?.command || !body.option)
    return []
  const result = await simulateInteraction(
    useDiscordClient(),
    { name: body.command, commandGuildId: body.commandGuildId, locale: body.locale, options: body.options },
    { option: body.option, value: body.value ?? '' },
  )
  outcome.status = result.status
  outcome.command = result.command
  if (!result.ok)
    throw createError({ statusCode: 422, statusMessage: 'Unable to load command suggestions.' })
  return result.choices
}))
