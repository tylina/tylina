import type { TranslationKey } from '../../../shared/locale'

export type SettingsCategoryId =
  | 'general'
  | 'editing'
  | 'preview'
  | 'files'
  | 'terminal'
  | 'agent'
  | 'integrations'
  | 'advanced'

export type SettingsItemId =
  | 'appearance'
  | 'language'
  | 'enter-behavior'
  | 'block-controls'
  | 'smooth-caret'
  | 'whitespace'
  | 'math-conversion'
  | 'external-edits'
  | 'files-summary'
  | 'terminal-summary'
  | 'agent-summary'
  | 'built-in-skills'
  | 'integrations-summary'
  | 'advanced-summary'

export interface SettingsCategory {
  id: SettingsCategoryId
  labelKey: TranslationKey
}

export interface SettingsSearchItem {
  id: SettingsItemId
  category: SettingsCategoryId
  labelKey: TranslationKey
  descriptionKey: TranslationKey
}

export const SETTINGS_CATEGORIES: SettingsCategory[] = [
  { id: 'general', labelKey: 'settings.category.general' },
  { id: 'editing', labelKey: 'settings.category.editing' },
  { id: 'preview', labelKey: 'settings.category.preview' },
  { id: 'files', labelKey: 'settings.category.files' },
  { id: 'terminal', labelKey: 'settings.category.terminal' },
  { id: 'agent', labelKey: 'settings.category.agent' },
  { id: 'integrations', labelKey: 'settings.category.integrations' },
  { id: 'advanced', labelKey: 'settings.category.advanced' }
]

export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  {
    id: 'appearance',
    category: 'general',
    labelKey: 'settings.appearance',
    descriptionKey: 'settings.appearanceDescription'
  },
  {
    id: 'language',
    category: 'general',
    labelKey: 'settings.language',
    descriptionKey: 'settings.languageDescription'
  },
  {
    id: 'enter-behavior',
    category: 'editing',
    labelKey: 'settings.enterBehavior',
    descriptionKey: 'settings.enterBehaviorDescription'
  },
  {
    id: 'block-controls',
    category: 'editing',
    labelKey: 'settings.blockControls',
    descriptionKey: 'settings.blockControlsDescription'
  },
  {
    id: 'smooth-caret',
    category: 'editing',
    labelKey: 'settings.smoothCaret',
    descriptionKey: 'settings.smoothCaretDescription'
  },
  {
    id: 'whitespace',
    category: 'preview',
    labelKey: 'settings.whitespace',
    descriptionKey: 'settings.whitespaceDescription'
  },
  {
    id: 'math-conversion',
    category: 'preview',
    labelKey: 'settings.mathConversion',
    descriptionKey: 'settings.mathConversionDescription'
  },
  {
    id: 'external-edits',
    category: 'files',
    labelKey: 'settings.externalEdits',
    descriptionKey: 'settings.externalEditsDescription'
  },
  {
    id: 'files-summary',
    category: 'files',
    labelKey: 'settings.filesTitle',
    descriptionKey: 'settings.filesDescription'
  },
  {
    id: 'terminal-summary',
    category: 'terminal',
    labelKey: 'settings.terminalTitle',
    descriptionKey: 'settings.terminalDescription'
  },
  {
    id: 'agent-summary',
    category: 'agent',
    labelKey: 'settings.agentTitle',
    descriptionKey: 'settings.agentDescription'
  },
  {
    id: 'built-in-skills',
    category: 'integrations',
    labelKey: 'settings.builtInSkills',
    descriptionKey: 'settings.builtInSkillsDescription'
  },
  {
    id: 'integrations-summary',
    category: 'integrations',
    labelKey: 'settings.integrationsTitle',
    descriptionKey: 'settings.integrationsDescription'
  },
  {
    id: 'advanced-summary',
    category: 'advanced',
    labelKey: 'settings.advancedTitle',
    descriptionKey: 'settings.advancedDescription'
  }
]

export function filterSettingsSearchItems({
  query,
  translate
}: {
  query: string
  translate(key: TranslationKey): string
}): SettingsSearchItem[] {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean)
  if (terms.length === 0) return SETTINGS_SEARCH_ITEMS
  const categoryLabels = new Map(
    SETTINGS_CATEGORIES.map((category) => [
      category.id,
      normalizeSearchText(translate(category.labelKey))
    ])
  )
  return SETTINGS_SEARCH_ITEMS.filter((item) => {
    const haystack = [
      translate(item.labelKey),
      translate(item.descriptionKey),
      categoryLabels.get(item.category) ?? ''
    ].map(normalizeSearchText).join(' ')
    return terms.every((term) => haystack.includes(term))
  })
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}
