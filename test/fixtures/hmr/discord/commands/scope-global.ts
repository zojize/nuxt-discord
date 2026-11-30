/** @name scoped */
export default (query?: string) => {
  describeOption(query, { autocomplete: () => [{ name: 'Global option', value: 'global' }] })
  return `global ${query ?? ''}`
}
