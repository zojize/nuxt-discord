import { policy } from 'discord/reference'
import { defineEventHandler } from 'h3'
import { referenceOAuth } from './access'

export default defineEventHandler(event => referenceOAuth(event, policy))
