import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type JSX
} from 'react'
import {
  THEORION_VARIANTS,
  type PackagePrefixModel,
  type TheorionBlockKind,
  type TheorionVariant
} from '@tylina/document-intelligence'
import IconArrowsExchange2 from '@tabler/icons-react/dist/esm/icons/IconArrowsExchange2.mjs'
import IconBinaryTree from '@tabler/icons-react/dist/esm/icons/IconBinaryTree.mjs'
import IconBook2 from '@tabler/icons-react/dist/esm/icons/IconBook2.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconChecklist from '@tabler/icons-react/dist/esm/icons/IconChecklist.mjs'
import IconCloud from '@tabler/icons-react/dist/esm/icons/IconCloud.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconHierarchy2 from '@tabler/icons-react/dist/esm/icons/IconHierarchy2.mjs'
import IconInfoCircle from '@tabler/icons-react/dist/esm/icons/IconInfoCircle.mjs'
import IconPackage from '@tabler/icons-react/dist/esm/icons/IconPackage.mjs'
import IconPencil from '@tabler/icons-react/dist/esm/icons/IconPencil.mjs'
import IconRainbow from '@tabler/icons-react/dist/esm/icons/IconRainbow.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconSquare from '@tabler/icons-react/dist/esm/icons/IconSquare.mjs'
import IconTableRow from '@tabler/icons-react/dist/esm/icons/IconTableRow.mjs'
import IconVectorBezier2 from '@tabler/icons-react/dist/esm/icons/IconVectorBezier2.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import {
  BlankDocumentOption,
  EditorToolResultTabs,
  type EditorToolResultView
} from '../editor-tools/preview-controls'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type {
  SourceToolIssue,
  SourceToolState
} from '../editor-tools/use-source-tool-transaction'
import {
  PACKAGE_PREFIX_CATALOG,
  THEORION_BLOCK_GROUPS,
  THEORION_VARIANT_COLORS,
  theorionBlockSupportsNumbering
} from './model'
import type { TheoremConfigurationMode } from './use-theorem-insertion-controller'

export function PackagePrefixModal({
  isOpen,
  model,
  state,
  previewOnBlankDocument,
  onChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onApply
}: {
  isOpen: boolean
  model: PackagePrefixModel
  state: SourceToolState
  previewOnBlankDocument: boolean
  onChange<K extends keyof PackagePrefixModel>(
    key: K,
    value: PackagePrefixModel[K]
  ): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onApply(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<EditorToolResultView>('preview')
  useModalEscape(isOpen, state.stage, onClose)
  useEffect(() => {
    if (isOpen) setResultView('preview')
  }, [isOpen])
  if (!isOpen) return null
  const canApply = state.stage !== 'error' && state.stage !== 'inserting'

  return (
    <div className="editorToolOverlay packageToolOverlay" role="presentation">
      <section
        className="editorToolWindow packagePrefixTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="package-prefix-title"
      >
        <header className="editorToolHeader">
          <span><IconPackage size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="package-prefix-title">{t('packagePrefix.title')}</h2>
            <p>{t('packagePrefix.subtitle')}</p>
          </div>
          <button
            type="button"
            aria-label={`${t('common.close')} ${t('packagePrefix.title')}`}
            disabled={state.stage === 'inserting'}
            onClick={onClose}
          >
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="packagePrefixBody">
          <nav className="packagePrefixCatalog" aria-label={t('packagePrefix.catalog')}>
            {PACKAGE_PREFIX_CATALOG.map((entry) => {
              const CatalogIcon = packageCatalogIcon(entry.id)
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-active={model.preset === entry.id ? 'true' : undefined}
                  aria-pressed={model.preset === entry.id}
                  onClick={() => onChange('preset', entry.id)}
                >
                  <CatalogIcon
                    data-package-prefix-icon={entry.id}
                    size={16}
                    stroke={1.65}
                    aria-hidden="true"
                  />
                  <span>
                    <strong>{entry.label}</strong>
                    <small>{t(`packagePrefix.package.${entry.id}`)}</small>
                  </span>
                  <i>v{entry.version}</i>
                </button>
              )
            })}
          </nav>

          <main className="packagePrefixConfiguration">
            <div className="packagePrefixConfigHeader">
              <span>
                {PACKAGE_PREFIX_CATALOG.find((entry) => entry.id === model.preset)?.label}
              </span>
              <small>{t('packagePrefix.semanticHint')}</small>
            </div>
            <PackageOptions model={model} onChange={onChange} />
            <section className="packagePrefixResult editorToolResultPane">
              <EditorToolResultTabs
                value={resultView}
                onChange={setResultView}
                actions={(
                  <>
                    <CompileBadge state={state} />
                    <BlankDocumentOption
                      checked={previewOnBlankDocument}
                      onChange={onPreviewOnBlankDocumentChange}
                    />
                  </>
                )}
              />
              {resultView === 'preview' ? (
                <PackagePrefixPreview state={state} />
              ) : (
                <pre className="packagePrefixSource editorToolGeneratedSource" role="tabpanel">
                  {state.draft?.replacement.trim() ?? t('packagePrefix.preparing')}
                </pre>
              )}
            </section>
          </main>
        </div>

        <footer className="packageToolFooter">
          <p>{state.issue ? toolIssueLabel(state.issue, t) : t('packagePrefix.footerHint')}</p>
          <button
            className="isPrimary"
            type="button"
            disabled={!canApply}
            onClick={onApply}
          >
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting'
              ? t('packagePrefix.applying')
              : t('packagePrefix.apply')}
          </button>
        </footer>
      </section>
    </div>
  )
}

export function TheoremSetupModal({
  isOpen,
  mode,
  blockKind,
  numbered,
  variant,
  isInspecting,
  state,
  inspectionError,
  previewOnBlankDocument,
  onBlockKindChange,
  onNumberedChange,
  onVariantChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onApply
}: {
  isOpen: boolean
  mode: TheoremConfigurationMode
  blockKind: TheorionBlockKind
  numbered: boolean
  variant: TheorionVariant
  isInspecting: boolean
  state: SourceToolState
  inspectionError: string | null
  previewOnBlankDocument: boolean
  onBlockKindChange(value: TheorionBlockKind): void
  onNumberedChange(value: boolean): void
  onVariantChange(value: TheorionVariant): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onApply(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [resultView, setResultView] = useState<EditorToolResultView>('preview')
  useModalEscape(isOpen, state.stage, onClose)
  useEffect(() => {
    if (isOpen) {
      setQuery('')
      setResultView('preview')
    }
  }, [isOpen])
  const visibleGroups = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return THEORION_BLOCK_GROUPS.map((group) => ({
      ...group,
      kinds: group.kinds.filter((kind) => (
        normalized.length === 0 ||
        kind.toLocaleLowerCase().includes(normalized) ||
        t(`theoremSetup.kind.${kind}`).toLocaleLowerCase().includes(normalized)
      ))
    })).filter((group) => group.kinds.length > 0)
  }, [query, t])
  if (!isOpen) return null
  const issue = inspectionErrorLabel(inspectionError, t) ??
    (state.issue ? toolIssueLabel(state.issue, t) : null)
  const isError = mode === 'error'
  const supportsNumbering = theorionBlockSupportsNumbering(blockKind)
  const canApply = !inspectionError &&
    !isError &&
    mode !== 'checking' &&
    state.stage !== 'error' &&
    state.stage !== 'inserting'

  return (
    <div className="editorToolOverlay packageToolOverlay" role="presentation">
      <section
        className="editorToolWindow theoremSetupTool"
        data-mode={mode ?? undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="theorem-setup-title"
      >
        <header className="editorToolHeader">
          <span><IconBook2 size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="theorem-setup-title">
              {t(isError ? 'theoremSetup.errorTitle' : 'theoremSetup.title')}
            </h2>
            <p>
              {t(isError ? 'theoremSetup.errorSubtitle' : 'theoremSetup.subtitle')}
            </p>
          </div>
          <button
            type="button"
            aria-label={`${t('common.close')} ${t('theoremSetup.title')}`}
            disabled={state.stage === 'inserting'}
            onClick={onClose}
          >
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="theoremSetupBody">
          {isError ? (
            <div className="packageToolState theoremInsertionError" role="alert">
              {issue ?? t('theoremSetup.errorUnknown')}
            </div>
          ) : (
            <>
              <section className="theoremKindPane">
                <label className="theoremKindSearch">
                  <IconSearch size={15} stroke={1.8} aria-hidden="true" />
                  <input
                    value={query}
                    placeholder={t('theoremSetup.search')}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                </label>
                <div className="theoremKindCatalog">
                  {visibleGroups.map((group) => {
                    const GroupIcon = theoremGroupIcon(group.id)
                    return (
                      <section key={group.id}>
                        <h3>{t(`theoremSetup.family.${group.id}`)}</h3>
                        <div>
                          {group.kinds.map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              data-active={blockKind === kind ? 'true' : undefined}
                              aria-pressed={blockKind === kind}
                              onClick={() => onBlockKindChange(kind)}
                            >
                              <GroupIcon size={14} stroke={1.7} aria-hidden="true" />
                              <span>{t(`theoremSetup.kind.${kind}`)}</span>
                            </button>
                          ))}
                        </div>
                      </section>
                    )
                  })}
                  {visibleGroups.length === 0 ? (
                    <p>{t('theoremSetup.noMatches')}</p>
                  ) : null}
                </div>
              </section>

              <main className="theoremConfiguration">
                <header className="theoremSelectionSummary">
                  <div>
                    <strong>{t(`theoremSetup.kind.${blockKind}`)}</strong>
                    <small>{theoremModeLabel(mode, t)}</small>
                  </div>
                  {isInspecting ? <span className="mathEditorSpinner" /> : null}
                </header>

                {supportsNumbering ? (
                  <section className="theoremCompactOption">
                    <strong>{t('theoremSetup.numbering')}</strong>
                    <div className="packageSegmented">
                      <button
                        type="button"
                        data-active={numbered ? 'true' : undefined}
                        onClick={() => onNumberedChange(true)}
                      >
                        {t('theoremSetup.numbered')}
                      </button>
                      <button
                        type="button"
                        data-active={!numbered ? 'true' : undefined}
                        onClick={() => onNumberedChange(false)}
                      >
                        {t('theoremSetup.unnumbered')}
                      </button>
                    </div>
                  </section>
                ) : null}

                {mode === 'setup' ? (
                  <section className="theoremStyleOption">
                    <strong>{t('theoremSetup.appearance')}</strong>
                    <div>
                      {THEORION_VARIANTS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          data-active={variant === item ? 'true' : undefined}
                          aria-pressed={variant === item}
                          style={{
                            '--theorem-variant-color': THEORION_VARIANT_COLORS[item]
                          } as CSSProperties}
                          onClick={() => onVariantChange(item)}
                        >
                          <TheorionVariantIcon variant={item} />
                          {t(`theoremSetup.variant.${item}`)}
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}

                <aside className="theoremPreview editorToolResultPane">
                  <EditorToolResultTabs
                    value={resultView}
                    onChange={setResultView}
                    actions={(
                      <BlankDocumentOption
                        checked={previewOnBlankDocument}
                        onChange={onPreviewOnBlankDocumentChange}
                      />
                    )}
                  />
                  {resultView === 'preview' ? (
                    <TheoremPreview
                      issue={issue}
                      mode={mode}
                      state={state}
                    />
                  ) : (
                    <pre className="theoremSource editorToolGeneratedSource" role="tabpanel">
                      {state.draft?.replacement ?? ''}
                    </pre>
                  )}
                </aside>
              </main>
            </>
          )}
        </div>

        <footer className="packageToolFooter">
          <p data-error={issue ? 'true' : undefined}>
            {isError
              ? t('theoremSetup.errorHint')
              : issue ?? t(mode === 'setup'
                ? 'theoremSetup.prefixHint'
                : 'theoremSetup.existingHint')}
          </p>
          {isError ? (
            <button className="isPrimary" type="button" onClick={onClose}>
              {t('common.close')}
            </button>
          ) : (
            <button
              className="isPrimary"
              type="button"
              disabled={!canApply}
              onClick={onApply}
            >
              <IconCheck size={16} stroke={1.9} />
              {state.stage === 'inserting'
                ? t('theoremSetup.applying')
                : t(mode === 'setup'
                  ? 'theoremSetup.applyWithSetup'
                  : 'theoremSetup.apply')}
            </button>
          )}
        </footer>
      </section>
    </div>
  )
}

function PackagePrefixPreview({ state }: { state: SourceToolState }): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <EditorToolPreviewPages
        className="packagePrefixPreviewPages"
        label={t('editorTool.preview')}
        pages={state.pages}
      />
    )
  }
  if (state.issue) {
    return (
      <div className="packageToolState" data-error="true">
        {toolIssueLabel(state.issue, t)}
      </div>
    )
  }
  return (
    <div className="packageToolState">
      <span className="mathEditorSpinner" />
      {t('packagePrefix.preparing')}
    </div>
  )
}

function TheoremPreview({
  state,
  mode,
  issue
}: {
  state: SourceToolState
  mode: TheoremConfigurationMode
  issue: string | null
}): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <EditorToolPreviewPages
        className="theoremPreviewPages"
        label={t('theoremSetup.preview')}
        pages={state.pages}
      />
    )
  }
  if (
    state.stage === 'planning' ||
    state.stage === 'compiling' ||
    mode === 'checking'
  ) {
    return (
      <div className="packageToolState">
        <span className="mathEditorSpinner" />
        {t('theoremSetup.compiling')}
      </div>
    )
  }
  return (
    <div className="packageToolState" data-error={issue ? 'true' : undefined}>
      {issue ?? t('theoremSetup.previewEmpty')}
    </div>
  )
}

function TheorionVariantIcon({
  variant
}: {
  variant: TheorionVariant
}): JSX.Element {
  const VariantIcon = theorionVariantIcon(variant)
  return (
    <VariantIcon
      data-theorion-variant-icon={variant}
      size={17}
      stroke={1.75}
      aria-hidden="true"
    />
  )
}

function theorionVariantIcon(variant: TheorionVariant): typeof IconSquare {
  if (variant === 'fancy') return IconSparkles
  if (variant === 'rainbow') return IconRainbow
  if (variant === 'clouds') return IconCloud
  return IconSquare
}

function packageCatalogIcon(
  preset: PackagePrefixModel['preset']
): typeof IconPackage {
  if (preset === 'cheq') return IconChecklist
  if (preset === 'codly') return IconCode
  if (preset === 'zebraw') return IconTableRow
  if (preset === 'theorion') return IconBook2
  if (preset === 'cetz') return IconVectorBezier2
  if (preset === 'fletcher') return IconArrowsExchange2
  if (preset === 'merman') return IconHierarchy2
  if (preset === 'lovelace') return IconBinaryTree
  return IconPackage
}

function theoremGroupIcon(
  family: (typeof THEORION_BLOCK_GROUPS)[number]['id']
): typeof IconBook2 {
  if (family === 'reasoning') return IconPencil
  if (family === 'callout') return IconInfoCircle
  return IconBook2
}

function theoremModeLabel(
  mode: TheoremConfigurationMode,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (mode === 'checking') return t('theoremSetup.checkingBinding')
  if (mode === 'setup') return t('theoremSetup.enableTheorion')
  return t('theoremSetup.useExistingBinding')
}

function PackageOptions({
  model,
  onChange
}: {
  model: PackagePrefixModel
  onChange<K extends keyof PackagePrefixModel>(
    key: K,
    value: PackagePrefixModel[K]
  ): void
}): JSX.Element {
  const { t } = useI18n()
  if (model.preset === 'theorion') {
    return (
      <OptionGroup label={t('packagePrefix.theorionVariant')}>
        <div className="packageSegmented">
          {THEORION_VARIANTS.map((variant) => (
            <button
              key={variant}
              className="packageTheorionVariant"
              type="button"
              data-active={model.theorionVariant === variant ? 'true' : undefined}
              style={{
                '--theorem-variant-color': THEORION_VARIANT_COLORS[variant]
              } as CSSProperties}
              onClick={() => onChange('theorionVariant', variant)}
            >
              <TheorionVariantIcon variant={variant} />
              {t(`theoremSetup.variant.${variant}`)}
            </button>
          ))}
        </div>
      </OptionGroup>
    )
  }
  if (model.preset === 'cheq') {
    return (
      <ToggleOption
        checked={model.cheqExtras}
        label={t('packagePrefix.cheqExtras')}
        hint={t('packagePrefix.cheqExtrasHint')}
        onChange={(value) => onChange('cheqExtras', value)}
      />
    )
  }
  if (model.preset === 'codly') {
    return (
      <ToggleOption
        checked={model.codlyLanguages}
        label={t('packagePrefix.codlyLanguages')}
        hint={t('packagePrefix.codlyLanguagesHint')}
        onChange={(value) => onChange('codlyLanguages', value)}
      />
    )
  }
  if (model.preset === 'zebraw') {
    return (
      <OptionGroup label={t('packagePrefix.zebrawTheme')}>
        <div className="packageSegmented">
          {(['default', 'zebra', 'zebraReverse'] as const).map((theme) => (
            <button
              key={theme}
              type="button"
              data-active={model.zebrawTheme === theme ? 'true' : undefined}
              onClick={() => onChange('zebrawTheme', theme)}
            >
              {t(`packagePrefix.zebrawTheme.${theme}`)}
            </button>
          ))}
        </div>
      </OptionGroup>
    )
  }
  if (model.preset === 'merman') {
    return (
      <OptionGroup label={t('packagePrefix.mermanMode')}>
        <div className="packageSegmented">
          {(['function', 'rawBlocks'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              data-active={model.mermanMode === mode ? 'true' : undefined}
              onClick={() => onChange('mermanMode', mode)}
            >
              {t(`packagePrefix.mermanMode.${mode}`)}
            </button>
          ))}
        </div>
      </OptionGroup>
    )
  }
  return (
    <p className="packagePrefixNoOptions">
      {t('packagePrefix.noOptions')}
    </p>
  )
}

function OptionGroup({
  label,
  children
}: {
  label: string
  children: JSX.Element
}): JSX.Element {
  return (
    <section className="packagePrefixOptionGroup">
      <strong>{label}</strong>
      {children}
    </section>
  )
}

function ToggleOption({
  checked,
  label,
  hint,
  onChange
}: {
  checked: boolean
  label: string
  hint: string
  onChange(value: boolean): void
}): JSX.Element {
  return (
    <label className="packagePrefixToggle">
      <span><strong>{label}</strong><small>{hint}</small></span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    </label>
  )
}

function CompileBadge({ state }: { state: SourceToolState }): JSX.Element {
  const { t } = useI18n()
  const key = state.stage === 'ready'
    ? 'packagePrefix.compiled'
    : state.stage === 'error'
      ? 'packagePrefix.compileFailed'
      : 'packagePrefix.compiling'
  return (
    <small className="packageToolCompileStatus" data-stage={state.stage}>
      {t(key)}
    </small>
  )
}

function useModalEscape(
  isOpen: boolean,
  stage: SourceToolState['stage'],
  onClose: () => void
): void {
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, stage])
}

function toolIssueLabel(
  issue: SourceToolIssue,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (issue.code === 'no-target') return t('packagePrefix.noTarget')
  if (issue.code === 'finish-lens') return t('packagePrefix.finishLens')
  if (issue.code === 'stale') return t('packagePrefix.stale')
  if (issue.code === 'compile') return `${t('packagePrefix.compileFailed')} ${issue.detail}`
  return t('packagePrefix.compileFailed')
}

function inspectionErrorLabel(
  error: string | null,
  t: ReturnType<typeof useI18n>['t']
): string | null {
  if (error === 'no-target') return t('packagePrefix.noTarget')
  if (error === 'stale') return t('packagePrefix.stale')
  return error
}
