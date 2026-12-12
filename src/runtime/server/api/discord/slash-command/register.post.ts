import { defineEventHandler } from 'h3'
import { auditDashboardAction } from '../../../../dashboard/audit'
import { useDiscordClient } from '../../../utils/useDiscordClient'

export default defineEventHandler(event => auditDashboardAction(event, 'sync', async (outcome) => {
  const results = await useDiscordClient().syncCommandRegistrations()
  const failures = results.filter(result => result.error !== undefined).length
  outcome.status = failures === 0 ? 'ok' : failures === results.length ? 'error' : 'partial'
  return results
}))
