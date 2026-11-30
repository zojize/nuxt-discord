import type { LocalizationMap } from 'discord.js'
import type { DiscordCommandReference, DiscordReferenceOption } from '../../types'
import type { DiscordLocale } from '../localization'
import { resolveDiscordLabel } from '../localization'

interface Name {
  name: string
  nameLocalizations?: LocalizationMap
}

interface Description {
  description: string
  descriptionLocalizations?: LocalizationMap
}

type Option = Omit<DiscordReferenceOption, 'choices'> & Name & Description & {
  choices?: (Name & { value: string | number })[]
}

/** This snapshot contains only fields and entries allowed by the reference policy. */
export interface ReferenceSource {
  availableLocales: DiscordLocale[]
  commands: (Description & { segments: Name[], options: Option[] })[]
  menus: (Name & { type: 'user' | 'message' })[]
}

export function localizeReference(source: ReferenceSource, locale?: DiscordLocale): DiscordCommandReference {
  function displayName(item: Name) {
    return resolveDiscordLabel(item.name, item.nameLocalizations, locale)
  }
  function displayDescription(item: Description) {
    return resolveDiscordLabel(item.description, item.descriptionLocalizations, locale)
  }
  function optionFields({ nameLocalizations, descriptionLocalizations, choices, ...fields }: Option): DiscordReferenceOption {
    return {
      ...fields,
      ...locale && {
        displayName: resolveDiscordLabel(fields.name, nameLocalizations, locale),
        displayDescription: resolveDiscordLabel(fields.description, descriptionLocalizations, locale),
      },
      ...choices && {
        choices: choices.map(choice => ({ name: choice.name, value: choice.value, ...locale && { displayName: displayName(choice) } })),
      },
    }
  }
  return {
    availableLocales: source.availableLocales,
    ...locale && { locale },
    commands: source.commands.map(cmd => ({
      name: cmd.segments.map(segment => segment.name).join(' '),
      description: cmd.description,
      ...locale && { displayName: cmd.segments.map(displayName).join(' '), displayDescription: displayDescription(cmd) },
      options: cmd.options.map(optionFields),
    })).sort((a, b) => a.name.localeCompare(b.name)),
    menus: source.menus.map(menu => ({ name: menu.name, type: menu.type, ...locale && { displayName: displayName(menu) } }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}
