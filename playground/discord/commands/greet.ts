/**
 * @name greet
 * @description Greet someone with a custom message
 * @param name The person to greet
 * @param style The greeting style
 */
export default (name: string, style: 'formal' | 'casual' | 'enthusiastic') => {
  describeOption(name, {
    minLength: 1,
    maxLength: 32,
    autocomplete: (value: string) => {
      const names = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve']
      const { t } = useDiscordI18n()
      return names.map(person => ({ name: t(`people.${person}`), value: person }))
        .filter(person => person.name.toLowerCase().startsWith(value.toLowerCase()))
    },
  })

  const { t } = useDiscordI18n()
  return t(`greet.${style}`, { name, upperName: name.toUpperCase() })
}
