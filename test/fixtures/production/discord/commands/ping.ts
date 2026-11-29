import { pong } from '~~/lib/replies'
import { useStorage } from '#imports'

/** Read the deployment's configured response. */
export default async (style?: string) => {
  describeOption(style, {
    description: 'Choose a reply style.',
    choices: [{ name: 'Brief', value: 'brief' }, { name: 'Detailed', value: 'detailed' }],
  })
  const storage = useStorage('data')
  await storage.setItem('reply', pong)
  return await storage.getItem<string>('reply') ?? ''
}
