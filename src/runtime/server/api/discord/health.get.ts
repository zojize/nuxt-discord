import { defineEventHandler, setResponseHeader } from 'h3'
import { useDiscordClient } from '../../utils/useDiscordClient'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  return useDiscordClient().getHealth()
})
