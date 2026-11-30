import type { AutocompleteInteraction } from 'discord.js'

export default (query: string, category?: string, detailed?: boolean) => {
  describeOption(query, {
    autocomplete: (value: string, interaction: AutocompleteInteraction) => {
      const category = interaction.options.getString('category') ?? 'result'
      const detail = interaction.options.getBoolean('detailed') === true ? ` (${interaction.locale})` : ''
      return [{ name: `${value} ${category}${detail}`, value }]
    },
  })
  return [query, category, detailed].filter(value => value !== undefined).join(' ')
}
