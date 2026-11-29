export const dashboardCommandsPath = '/discord/slash-commands'

export function configuredOrigin(origin?: string) {
  const url = origin && URL.canParse(origin) ? new URL(origin) : undefined
  if (!url || url.origin !== origin)
    return
  if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    return url
}
