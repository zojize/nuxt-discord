/**
 * @name scoped
 * @guild 100000000000000123
 */
export default (query?: string) => {
  describeOption(query, { autocomplete: () => [{ name: 'Server option', value: 'server' }] })
  return `server ${query ?? ''}`
}
