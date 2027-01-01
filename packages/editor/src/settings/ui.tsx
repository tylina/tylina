import { useEditorHost } from '../app/editor-host'
import { CompilerFeatureSetting } from './compiler-settings'
import IconAdjustments from '@tabler/icons-react/dist/esm/icons/IconAdjustments.mjs'
import IconBrain from '@tabler/icons-react/dist/esm/icons/IconBrain.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconClockEdit from '@tabler/icons-react/dist/esm/icons/IconClockEdit.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconKeyboard from '@tabler/icons-react/dist/esm/icons/IconKeyboard.mjs'
import IconLanguage from '@tabler/icons-react/dist/esm/icons/IconLanguage.mjs'
import IconPalette from '@tabler/icons-react/dist/esm/icons/IconPalette.mjs'
import IconRobot from '@tabler/icons-react/dist/esm/icons/IconRobot.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconSettings from '@tabler/icons-react/dist/esm/icons/IconSettings.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconTerminal2 from '@tabler/icons-react/dist/esm/icons/IconTerminal2.mjs'
import IconTypography from '@tabler/icons-react/dist/esm/icons/IconTypography.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'

import {
  DEFAULT_TERMINAL_FONT_FAMILY,
  MAX_EDITOR_TYPOGRAPHY_FONT_SIZE,
  MIN_EDITOR_TYPOGRAPHY_FONT_SIZE
} from '@tylina/editor-host/editor-settings'
import type {
  ColorThemePreference,
  DocumentBlockControlMode,
  DocumentEnterBehavior,
  ExternalEditAnimationMode,
  MathConversionPreference,
  WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import type { LocalePreference, TranslationKey } from '@tylina/editor-host/locale'
import { useI18n } from '../app/locale'
import {
  AgentSettingsItem,
  type AppAgentSettings
} from './agent-settings'
import { BuiltInSkillSettingsItem } from './built-in-skills'
import { ManagedSkillSettingsItem } from './managed-skills'
import type { ManagedSkillsApi } from '@tylina/editor-host/managed-skills'
import {
  McpSettingsItem,
  type AppMcpSettings
} from './mcp-settings'
import {
  filterSettingsSearchItems,
  SETTINGS_CATEGORIES,
  SETTINGS_SEARCH_ITEMS,
  type SettingsCategoryId,
  type SettingsItemId
} from './model'

export interface AppSettingsValues {
  uiScale: number
  colorTheme: ColorThemePreference
  locale: LocalePreference
  whitespaceHintDisplay: WhitespaceHintDisplay
  documentBlockControlMode: DocumentBlockControlMode
  documentEnterBehavior: DocumentEnterBehavior
  smoothCaretAnimationEnabled: boolean
  automaticPreambleEntryEnabled: boolean
  externalEditAnimationMode: ExternalEditAnimationMode
  mathConversion: MathConversionPreference
  sourceFontFamily: string
  terminalFontFamily: string
  sourceFontSize: number
  aiFontSize: number
}

export type AppSettingsUpdate =
  | { id: 'color-theme'; value: ColorThemePreference }
  | { id: 'locale'; value: LocalePreference }
  | { id: 'whitespace'; value: WhitespaceHintDisplay }
  | { id: 'block-controls'; value: DocumentBlockControlMode }
  | { id: 'enter-behavior'; value: DocumentEnterBehavior }
  | { id: 'smooth-caret'; value: boolean }
  | { id: 'automatic-preamble-entry'; value: boolean }
  | { id: 'external-edits'; value: ExternalEditAnimationMode }
  | { id: 'math-conversion'; value: MathConversionPreference }
  | { id: 'source-font-family' | 'terminal-font-family'; value: string }
  | { id: 'source-font-size' | 'ai-font-size' | 'ui-scale'; value: number }

export function AppSettingsModal({
  initialCategory = 'general',
  values,
  agentSettings,
  mcpSettings,
  managedSkills,
  workspaceRootPath = '',
  onUpdate,
  onClose
}: {
  initialCategory?: SettingsCategoryId
  values: AppSettingsValues
  agentSettings?: AppAgentSettings
  mcpSettings?: AppMcpSettings
  managedSkills?: ManagedSkillsApi
  workspaceRootPath?: string
  onUpdate(update: AppSettingsUpdate): Promise<void>
  onClose(): void
}): JSX.Element {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategoryId>(initialCategory)
  const [query, setQuery] = useState('')
  const [pendingId, setPendingId] = useState<AppSettingsUpdate['id'] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const typographyRevision = useRef(0)
  const deferredQuery = useDeferredValue(query)
  const isSearching = deferredQuery.trim().length > 0
  const visibleItems = useMemo(
    () => isSearching
      ? filterSettingsSearchItems({
          query: deferredQuery,
          translate: (key) => t(key)
        })
      : SETTINGS_SEARCH_ITEMS.filter((item) => item.category === activeCategory),
    [activeCategory, deferredQuery, isSearching, t]
  )
  const visibleCategories = useMemo(
    () => SETTINGS_CATEGORIES.filter((category) =>
      visibleItems.some((item) => item.category === category.id)
    ),
    [visibleItems]
  )

  useEffect(() => {
    const previousFocus = document.activeElement
    searchRef.current?.focus()
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  const applyUpdate = async (update: AppSettingsUpdate): Promise<void> => {
    if (pendingId) return
    // The typography store publishes drafts synchronously and serializes host
    // writes. Locking the modal here blurs the input and drops subsequent keys.
    const liveFontEdit =
      update.id === 'source-font-family' || update.id === 'terminal-font-family' ||
      update.id === 'source-font-size' || update.id === 'ai-font-size'
    // Changing scale saves the same typography snapshot, but still locks the select.
    const savesTypography = liveFontEdit || update.id === 'ui-scale'
    const revision = savesTypography ? ++typographyRevision.current : null
    if (!liveFontEdit) setPendingId(update.id)
    setError(null)
    try {
      await onUpdate(update)
    } catch (nextError) {
      if (revision !== null && revision !== typographyRevision.current) return
      setError(t('settings.updateFailed', {
        message: nextError instanceof Error ? nextError.message : String(nextError)
      }))
    } finally {
      if (!liveFontEdit) setPendingId(null)
    }
  }

  return (
    <div
      ref={rootRef}
      className="appSettingsOverlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={(event) => {
        if (
          event.key.toLocaleLowerCase() === 'f' &&
          (event.metaKey || event.ctrlKey)
        ) {
          event.preventDefault()
          searchRef.current?.focus()
          searchRef.current?.select()
          return
        }
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          if (query) {
            setQuery('')
            searchRef.current?.focus()
          } else {
            onClose()
          }
          return
        }
        if (event.key === 'Tab') trapModalFocus(event, rootRef.current)
      }}
    >
      <section className="appSettingsWindow">
        <header className="appSettingsHeader">
          <span className="appSettingsHeaderIcon" aria-hidden="true">
            <IconSettings size={19} stroke={1.65} />
          </span>
          <span>
            <h1 id="app-settings-title">{t('settings.title')}</h1>
            <p>{t('settings.subtitle')}</p>
          </span>
          <label className="appSettingsSearch">
            <IconSearch size={16} stroke={1.7} aria-hidden="true" />
            <input
              ref={searchRef}
              value={query}
              placeholder={t('settings.search')}
              aria-label={t('settings.search')}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            {query ? (
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}
              >
                <IconX size={13} stroke={1.9} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="appSettingsClose"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <IconX size={20} stroke={1.8} aria-hidden="true" />
          </button>
        </header>

        <div className="appSettingsBody">
          <nav className="appSettingsNavigation" aria-label={t('settings.title')}>
            {SETTINGS_CATEGORIES.map((category) => (
              <button
                key={category.id}
                type="button"
                data-settings-category={category.id}
                data-active={!isSearching && activeCategory === category.id
                  ? 'true'
                  : undefined}
                onClick={() => {
                  setActiveCategory(category.id)
                  setQuery('')
                }}
              >
                <span aria-hidden="true">{getCategoryIcon(category.id)}</span>
                <span>{t(category.labelKey)}</span>
                <IconChevronRight
                  className="appSettingsNavigationArrow"
                  size={13}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </button>
            ))}
          </nav>

          <main className="appSettingsContent">
            {error ? <div className="appSettingsError" role="alert">{error}</div> : null}
            {isSearching ? (
              <div className="appSettingsContentHeading">
                <span>{t('settings.searchResults')}</span>
                <small>{visibleItems.length}</small>
              </div>
            ) : null}
            {visibleItems.length === 0 ? (
              <div className="appSettingsEmpty">
                <IconSearch size={22} stroke={1.5} aria-hidden="true" />
                <span>{t('settings.noResults', { query: deferredQuery.trim() })}</span>
              </div>
            ) : visibleCategories.map((category) => (
              <section
                key={category.id}
                className="appSettingsSection"
                aria-labelledby={`app-settings-category-${category.id}`}
              >
                <h2 id={`app-settings-category-${category.id}`}>
                  {t(category.labelKey)}
                </h2>
                <div className="appSettingsGroup">
                  {visibleItems
                    .filter((item) => item.category === category.id)
                    .map((item) => (
                      <SettingsItem
                        key={item.id}
                        id={item.id}
                        values={values}
                        agentSettings={agentSettings}
                        mcpSettings={mcpSettings}
                        managedSkills={managedSkills}
                        workspaceRootPath={workspaceRootPath}
                        disabled={pendingId !== null}
                        onUpdate={applyUpdate}
                      />
                    ))}
                </div>
              </section>
            ))}
          </main>
        </div>

        {!visibleItems.some((item) =>
          item.id === 'agent-summary' ||
          item.id === 'mcp-servers' ||
          item.id === 'managed-skills'
        ) && <footer className="appSettingsFooter">
          <IconCheck size={13} stroke={1.8} aria-hidden="true" />
          <span>{t('settings.savedAutomatically')}</span>
        </footer>}
      </section>
    </div>
  )
}

function SettingsItem({
  id,
  values,
  agentSettings,
  mcpSettings,
  managedSkills,
  workspaceRootPath,
  disabled,
  onUpdate
}: {
  id: SettingsItemId
  values: AppSettingsValues
  agentSettings?: AppAgentSettings
  mcpSettings?: AppMcpSettings
  managedSkills?: ManagedSkillsApi
  workspaceRootPath: string
  disabled: boolean
  onUpdate(update: AppSettingsUpdate): Promise<void>
}): JSX.Element {
  const { t } = useI18n()
  if (id === 'compiler-html') return <CompilerFeatureSetting feature="html" />
  if (id === 'compiler-a11y-extras') return <CompilerFeatureSetting feature="a11y-extras" />
  if (id === 'agent-summary') {
    return <AgentSettingsItem settings={agentSettings} />
  }
  if (id === 'mcp-servers') return <McpSettingsItem settings={mcpSettings} />
  if (id === 'built-in-skills') return <BuiltInSkillSettingsItem />
  if (id === 'managed-skills') return (
    <ManagedSkillSettingsItem
      key={workspaceRootPath}
      api={managedSkills}
      workspaceRootPath={workspaceRootPath}
    />
  )
  const item = SETTINGS_SEARCH_ITEMS.find((candidate) => candidate.id === id)
  if (!item) return <></>
  const control = createSettingControl({ id, values, disabled, onUpdate, t })

  return (
    <article
      className="appSettingsItem"
      data-informational={control ? undefined : 'true'}
      data-settings-item={id}
    >
      <span className="appSettingsItemIcon" aria-hidden="true">
        {getItemIcon(id)}
      </span>
      <span className="appSettingsItemText">
        <strong>{t(item.labelKey)}</strong>
        <small>{t(item.descriptionKey)}</small>
      </span>
      {control ? <span className="appSettingsItemControl">{control}</span> : null}
    </article>
  )
}

function createSettingControl({
  id,
  values,
  disabled,
  onUpdate,
  t
}: {
  id: SettingsItemId
  values: AppSettingsValues
  disabled: boolean
  onUpdate(update: AppSettingsUpdate): Promise<void>
  t(key: TranslationKey): string
}): ReactNode {
  if (id === 'ui-scale') {
    return <SettingsSelect
      value={String(values.uiScale)}
      disabled={disabled}
      label={t('settings.uiScale')}
      options={[['1', '100%'], ['1.1', '110%'], ['1.25', '125%'], ['1.5', '150%']]}
      onChange={(value) => onUpdate({ id: 'ui-scale', value: Number(value) })}
    />
  }
  if (id === 'appearance') {
    return <SettingsChoices
      value={values.colorTheme}
      disabled={disabled}
      options={[
        ['system', t('settings.theme.system')],
        ['light', t('settings.theme.light')],
        ['dark', t('settings.theme.dark')]
      ]}
      onChange={(value) => onUpdate({ id: 'color-theme', value })}
    />
  }
  if (id === 'language') {
    return <SettingsChoices
      value={values.locale}
      disabled={disabled}
      options={[
        ['system', t('settings.language.system')],
        ['en', t('settings.language.english')],
        ['zh-CN', t('settings.language.chinese')]
      ]}
      onChange={(value) => onUpdate({ id: 'locale', value })}
    />
  }
  if (id === 'enter-behavior') {
    return <SettingsChoices
      value={values.documentEnterBehavior}
      disabled={disabled}
      options={[
        ['paragraph-break', t('settings.enter.paragraph')],
        ['line-break', t('settings.enter.line')]
      ]}
      onChange={(value) => onUpdate({ id: 'enter-behavior', value })}
    />
  }
  if (id === 'terminal-font-family') {
    return <SettingsTextInput
      value={values.terminalFontFamily}
      label={t('settings.terminalFontFamily')}
      disabled={disabled}
      resetValue={DEFAULT_TERMINAL_FONT_FAMILY}
      onChange={(value) => onUpdate({ id: 'terminal-font-family', value })}
    />
  }
  if (id === 'source-font-family') {
    return <SettingsTextInput
      value={values.sourceFontFamily}
      label={t('settings.sourceFontFamily')}
      disabled={disabled}
      onChange={(value) => onUpdate({ id: 'source-font-family', value })}
    />
  }
  if (id === 'source-font-size' || id === 'ai-font-size') {
    const source = id === 'source-font-size'
    return <SettingsNumberInput
      value={source ? values.sourceFontSize : values.aiFontSize}
      label={t(source ? 'settings.sourceFontSize' : 'settings.aiFontSize')}
      disabled={disabled}
      onChange={(value) => onUpdate({ id, value })}
    />
  }
  if (id === 'block-controls') {
    return <SettingsSelect
      value={values.documentBlockControlMode}
      disabled={disabled}
      label={t('settings.blockControls')}
      options={[
        ['off', t('settings.blockControls.off')],
        ['caret', t('settings.blockControls.caret')],
        ['hover', t('settings.blockControls.hover')],
        ['hover-delayed', t('settings.blockControls.delayed')]
      ]}
      onChange={(value) => onUpdate({ id: 'block-controls', value })}
    />
  }
  if (id === 'smooth-caret') {
    return <SettingsSwitch
      checked={values.smoothCaretAnimationEnabled}
      disabled={disabled}
      label={t('settings.smoothCaret')}
      onChange={(value) => onUpdate({ id: 'smooth-caret', value })}
    />
  }
  if (id === 'automatic-preamble-entry') {
    return <SettingsSwitch
      checked={values.automaticPreambleEntryEnabled}
      disabled={disabled}
      label={t('settings.automaticPreambleEntry')}
      onChange={(value) => onUpdate({ id: 'automatic-preamble-entry', value })}
    />
  }
  if (id === 'whitespace') {
    return <SettingsChoices
      value={values.whitespaceHintDisplay}
      disabled={disabled}
      options={[
        ['off', t('settings.whitespace.off')],
        ['symbol', t('settings.whitespace.symbol')],
        ['color', t('settings.whitespace.color')]
      ]}
      onChange={(value) => onUpdate({ id: 'whitespace', value })}
    />
  }
  if (id === 'math-conversion') {
    return <SettingsChoices
      value={values.mathConversion}
      disabled={disabled}
      options={[
        ['native-typst', t('settings.math.native')],
        ['mitex', t('settings.math.mitex')]
      ]}
      onChange={(value) => onUpdate({ id: 'math-conversion', value })}
    />
  }
  if (id === 'external-edits') {
    return <SettingsSelect
      value={values.externalEditAnimationMode}
      disabled={disabled}
      label={t('settings.externalEdits')}
      options={[
        ['adaptive', t('settings.externalEdits.adaptive')],
        ['nodes', t('settings.externalEdits.nodes')],
        ['off', t('settings.externalEdits.off')]
      ]}
      onChange={(value) => onUpdate({ id: 'external-edits', value })}
    />
  }
  return null
}

function SettingsChoices<Value extends string>({
  value,
  options,
  disabled,
  onChange
}: {
  value: Value
  options: ReadonlyArray<readonly [Value, string]>
  disabled: boolean
  onChange(value: Value): Promise<void>
}): JSX.Element {
  return (
    <span className="appSettingsChoices">
      {options.map(([optionValue, label]) => (
        <button
          key={optionValue}
          type="button"
          aria-pressed={value === optionValue}
          disabled={disabled}
          onClick={() => void onChange(optionValue)}
        >
          {label}
        </button>
      ))}
    </span>
  )
}

function SettingsSelect<Value extends string>({
  value,
  options,
  label,
  disabled,
  onChange
}: {
  value: Value
  options: ReadonlyArray<readonly [Value, string]>
  label: string
  disabled: boolean
  onChange(value: Value): Promise<void>
}): JSX.Element {
  return (
    <select
      value={value}
      aria-label={label}
      disabled={disabled}
      onChange={(event) => void onChange(event.currentTarget.value as Value)}
    >
      {options.map(([optionValue, optionLabel]) => (
        <option key={optionValue} value={optionValue}>{optionLabel}</option>
      ))}
    </select>
  )
}

function isValidFontFamily(value: string): boolean {
  return value.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(value)
}

function SettingsTextInput({
  value,
  label,
  disabled,
  resetValue,
  onChange
}: {
  value: string
  label: string
  disabled: boolean
  resetValue?: string
  onChange(value: string): Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState(value)
  const isEditingRef = useRef(false)
  const composing = useRef(false)
  const updateDraft = (next: string): void => {
    setDraft(next)
    const trimmed = next.trim()
    if (!composing.current && trimmed && trimmed !== value && isValidFontFamily(trimmed)) {
      void onChange(trimmed)
    }
  }
  useEffect(() => {
    if (!isEditingRef.current) setDraft(value)
  }, [value])
  return (
    <input
      type="text"
      value={draft}
      maxLength={256}
      aria-label={label}
      disabled={disabled}
      onFocus={() => { isEditingRef.current = true }}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={(event) => {
        composing.current = false
        updateDraft(event.currentTarget.value)
      }}
      onChange={(event) => updateDraft(event.currentTarget.value)}
      onBlur={(event) => {
        isEditingRef.current = false
        composing.current = false
        const trimmed = event.currentTarget.value.trim()
        if (!trimmed) {
          setDraft(resetValue ?? value)
          if (resetValue !== undefined) void onChange(resetValue)
        } else if (isValidFontFamily(trimmed)) {
          setDraft(trimmed)
          if (trimmed !== value) void onChange(trimmed)
        } else {
          setDraft(value)
        }
      }}
    />
  )
}

function SettingsNumberInput({
  value,
  label,
  disabled,
  onChange
}: {
  value: number
  label: string
  disabled: boolean
  onChange(value: number): Promise<void>
}): JSX.Element {
  const windows = useEditorHost()?.platform === 'win32'
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  // Avoid the native numeric widget on Windows while retaining explicit validation.
  return (
    <input
      type={windows ? 'text' : 'number'}
      inputMode={windows ? 'numeric' : undefined}
      min={windows ? undefined : MIN_EDITOR_TYPOGRAPHY_FONT_SIZE}
      max={windows ? undefined : MAX_EDITOR_TYPOGRAPHY_FONT_SIZE}
      step={windows ? undefined : 1}
      value={draft}
      aria-label={label}
      disabled={disabled}
      onKeyDown={(event) => {
        if (!windows || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
        event.preventDefault()
        const current = /^\d+$/.test(draft) ? Number(draft) : value
        const next = Math.min(MAX_EDITOR_TYPOGRAPHY_FONT_SIZE, Math.max(
          MIN_EDITOR_TYPOGRAPHY_FONT_SIZE,
          current + (event.key === 'ArrowUp' ? 1 : -1)
        ))
        setDraft(String(next))
        if (next !== value) void onChange(next)
      }}
      onChange={(event) => {
        const next = event.currentTarget.value
        setDraft(next)
        if (!next || (windows && !/^\d+$/.test(next))) return
        const parsed = Number(next)
        if (
          Number.isInteger(parsed) &&
          parsed >= MIN_EDITOR_TYPOGRAPHY_FONT_SIZE &&
          parsed <= MAX_EDITOR_TYPOGRAPHY_FONT_SIZE
        ) {
          void onChange(parsed)
        }
      }}
      onBlur={() => {
        const parsed = Number(draft)
        if (
          (windows && !/^\d+$/.test(draft)) ||
          !Number.isInteger(parsed) ||
          parsed < MIN_EDITOR_TYPOGRAPHY_FONT_SIZE ||
          parsed > MAX_EDITOR_TYPOGRAPHY_FONT_SIZE
        ) {
          setDraft(String(value))
        }
      }}
    />
  )
}

function SettingsSwitch({
  checked,
  label,
  disabled,
  onChange
}: {
  checked: boolean
  label: string
  disabled: boolean
  onChange(value: boolean): Promise<void>
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      className="appSettingsSwitch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => void onChange(!checked)}
    >
      <span />
    </button>
  )
}

function getCategoryIcon(category: SettingsCategoryId): JSX.Element {
  const props = { size: 15, stroke: 1.7 }
  switch (category) {
    case 'general': return <IconAdjustments {...props} />
    case 'editing': return <IconKeyboard {...props} />
    case 'preview': return <IconEye {...props} />
    case 'files': return <IconHistory {...props} />
    case 'terminal': return <IconTerminal2 {...props} />
    case 'agent': return <IconSparkles {...props} />
    case 'integrations': return <IconBrain {...props} />
    case 'advanced': return <IconCode {...props} />
  }
}

function getItemIcon(item: SettingsItemId): JSX.Element {
  const props = { size: 17, stroke: 1.65 }
  switch (item) {
    case 'appearance': return <IconPalette {...props} />
    case 'language': return <IconLanguage {...props} />
    case 'enter-behavior': return <IconTypography {...props} />
    case 'ui-scale':
    case 'source-font-family': return <IconTypography {...props} />
    case 'source-font-size': return <IconCode {...props} />
    case 'ai-font-size': return <IconSparkles {...props} />
    case 'block-controls': return <IconAdjustments {...props} />
    case 'smooth-caret': return <IconClockEdit {...props} />
    case 'automatic-preamble-entry': return <IconCode {...props} />
    case 'whitespace': return <IconEye {...props} />
    case 'math-conversion': return <IconCode {...props} />
    case 'external-edits': return <IconClockEdit {...props} />
    case 'files-summary': return <IconHistory {...props} />
    case 'terminal-font-family':
    case 'terminal-summary': return <IconTerminal2 {...props} />
    case 'agent-summary': return <IconRobot {...props} />
    case 'mcp-servers': return <IconBrain {...props} />
    case 'built-in-skills': return <IconSparkles {...props} />
    case 'managed-skills': return <IconSparkles {...props} />
    case 'compiler-html':
    case 'compiler-a11y-extras': return <IconCode {...props} />
  }
}

function trapModalFocus(
  event: ReactKeyboardEvent<HTMLDivElement>,
  root: HTMLDivElement | null
): void {
  if (!root) return
  const focusable = [...root.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), ' +
    'select:not(:disabled), [tabindex]:not([tabindex="-1"])'
  )].filter((element) => element.offsetParent !== null)
  if (focusable.length === 0) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}
