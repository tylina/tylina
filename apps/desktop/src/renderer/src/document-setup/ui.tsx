import { useEffect, useState, type JSX, type ReactNode } from 'react'
import {
  PAGE_PAPERS,
  type DocumentSetupModel,
  type PagePaper
} from '@tylina/document-intelligence'
import IconAlignJustified from '@tabler/icons-react/dist/esm/icons/IconAlignJustified.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconFileSettings from '@tabler/icons-react/dist/esm/icons/IconFileSettings.mjs'
import IconTypography from '@tabler/icons-react/dist/esm/icons/IconTypography.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'

const FONT_SUGGESTIONS = [
  'Libertinus Serif',
  'New Computer Modern',
  'Noto Serif CJK SC',
  'Noto Sans CJK SC'
]

export function DocumentSetupModal({
  isOpen,
  model,
  state,
  previewOnBlankDocument,
  onChange,
  onPaperChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onApply
}: {
  isOpen: boolean
  model: DocumentSetupModel
  state: SourceToolState
  previewOnBlankDocument: boolean
  onChange<K extends keyof DocumentSetupModel>(key: K, value: DocumentSetupModel[K]): void
  onPaperChange(paper: PagePaper): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onApply(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')
  useEffect(() => {
    if (isOpen) setResultView('preview')
  }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

  if (!isOpen) return null
  const canApply = state.stage !== 'error' && state.stage !== 'inserting'

  return (
    <div className="editorToolOverlay documentSetupOverlay" role="presentation">
      <section className="editorToolWindow documentSetupTool" role="dialog" aria-modal="true" aria-labelledby="document-setup-title">
        <header className="editorToolHeader">
          <span><IconFileSettings size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="document-setup-title">{t('documentSetup.title')}</h2>
            <p>{t('documentSetup.subtitle')}</p>
          </div>
          <button type="button" aria-label={`${t('common.close')} ${t('documentSetup.title')}`} disabled={state.stage === 'inserting'} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="documentSetupBody">
          <div className="documentSetupControls">
            <SetupSection
              title={t('documentSetup.page')}
              icon={<IconFileSettings size={16} />}
              checked={model.includePage}
              onChecked={(checked) => onChange('includePage', checked)}
            >
              <div className="documentSetupPaperList">
                {PAGE_PAPERS.map((paper) => (
                  <button key={paper} type="button" data-active={paper === model.paper ? 'true' : undefined} aria-pressed={paper === model.paper} disabled={!model.includePage} onClick={() => onPaperChange(paper)}>
                    <span className={`documentSetupPaper is-${paper}`} aria-hidden="true" />
                    {t(`documentSetup.paper.${paper}`)}
                  </button>
                ))}
              </div>
              <div className="documentSetupFieldGrid">
                <label>{t('documentSetup.orientation')}
                  <select disabled={!model.includePage} value={model.landscape ? 'landscape' : 'portrait'} onChange={(event) => onChange('landscape', event.currentTarget.value === 'landscape')}>
                    <option value="portrait">{t('documentSetup.portrait')}</option>
                    <option value="landscape">{t('documentSetup.landscape')}</option>
                  </select>
                </label>
                <NumberField label={t('documentSetup.marginHorizontal')} value={model.marginHorizontalMm} min={0} max={200} step={1} suffix="mm" disabled={!model.includePage} onChange={(value) => onChange('marginHorizontalMm', value)} />
                <NumberField label={t('documentSetup.marginVertical')} value={model.marginVerticalMm} min={0} max={200} step={1} suffix="mm" disabled={!model.includePage} onChange={(value) => onChange('marginVerticalMm', value)} />
                <label>{t('documentSetup.columns')}
                  <select disabled={!model.includePage} value={model.columns} onChange={(event) => onChange('columns', Number(event.currentTarget.value))}>
                    {[1, 2, 3, 4].map((columns) => <option key={columns} value={columns}>{columns}</option>)}
                  </select>
                </label>
              </div>
              <label className="documentSetupCheck"><input type="checkbox" checked={model.pageNumbering} disabled={!model.includePage} onChange={(event) => onChange('pageNumbering', event.currentTarget.checked)} />{t('documentSetup.pageNumbers')}</label>
            </SetupSection>

            <SetupSection
              title={t('documentSetup.typography')}
              icon={<IconTypography size={16} />}
              checked={model.includeText}
              onChecked={(checked) => onChange('includeText', checked)}
            >
              <div className="documentSetupFieldGrid">
                <label className="isWide">{t('documentSetup.fontFamily')}
                  <input list="document-setup-fonts" disabled={!model.includeText} value={model.fontFamily} onChange={(event) => onChange('fontFamily', event.currentTarget.value)} />
                  <datalist id="document-setup-fonts">{FONT_SUGGESTIONS.map((font) => <option key={font} value={font} />)}</datalist>
                </label>
                <NumberField label={t('documentSetup.fontSize')} value={model.fontSizePt} min={4} max={144} step={0.5} suffix="pt" disabled={!model.includeText} onChange={(value) => onChange('fontSizePt', value)} />
              </div>
            </SetupSection>

            <SetupSection
              title={t('documentSetup.paragraph')}
              icon={<IconAlignJustified size={16} />}
              checked={model.includeParagraph}
              onChecked={(checked) => onChange('includeParagraph', checked)}
            >
              <div className="documentSetupFieldGrid">
                <NumberField label={t('documentSetup.leading')} value={model.leadingEm} min={0} max={10} step={0.05} suffix="em" disabled={!model.includeParagraph} onChange={(value) => onChange('leadingEm', value)} />
                <NumberField label={t('documentSetup.paragraphSpacing')} value={model.paragraphSpacingEm} min={0} max={20} step={0.1} suffix="em" disabled={!model.includeParagraph} onChange={(value) => onChange('paragraphSpacingEm', value)} />
                <NumberField label={t('documentSetup.firstLineIndent')} value={model.firstLineIndentEm} min={-20} max={20} step={0.25} suffix="em" disabled={!model.includeParagraph} onChange={(value) => onChange('firstLineIndentEm', value)} />
              </div>
              <label className="documentSetupCheck"><input type="checkbox" checked={model.justify} disabled={!model.includeParagraph} onChange={(event) => onChange('justify', event.currentTarget.checked)} />{t('documentSetup.justify')}</label>
            </SetupSection>
          </div>

          <aside className="documentSetupPreviewPane editorToolResultPane">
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
              <DocumentSetupPreview state={state} />
            ) : (
              <pre className="documentSetupSource editorToolGeneratedSource" role="tabpanel">
                {state.draft?.replacement.trim() ?? ''}
              </pre>
            )}
          </aside>
        </div>

        <footer className="documentSetupFooter">
          <p>{state.issue ? toolIssueLabel(state.issue, t) : t('documentSetup.prefixHint')}</p>
          <button className="isPrimary" type="button" disabled={!canApply} onClick={onApply}>
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting' ? t('documentSetup.applying') : t('documentSetup.apply')}
          </button>
        </footer>
      </section>
    </div>
  )
}

function SetupSection({ title, icon, checked, onChecked, children }: {
  title: string
  icon: JSX.Element
  checked: boolean
  onChecked(checked: boolean): void
  children: ReactNode
}): JSX.Element {
  return (
    <section className="documentSetupSection" data-enabled={checked ? 'true' : undefined}>
      <header><span>{icon}{title}</span><input aria-label={title} type="checkbox" checked={checked} onChange={(event) => onChecked(event.currentTarget.checked)} /></header>
      {children}
    </section>
  )
}

function NumberField({ label, value, min, max, step, suffix, disabled, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix: string
  disabled: boolean
  onChange(value: number): void
}): JSX.Element {
  return <label>{label}<span className="documentSetupNumber"><input type="number" value={value} min={min} max={max} step={step} disabled={disabled} onChange={(event) => {
    const next = event.currentTarget.valueAsNumber
    if (Number.isFinite(next)) onChange(next)
  }} /><i>{suffix}</i></span></label>
}

function DocumentSetupPreview({ state }: { state: SourceToolState }): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <EditorToolPreviewPages
        className="documentSetupPreviewPages"
        label={t('documentSetup.preview')}
        pages={state.pages}
      />
    )
  }
  if (state.issue) return <div className="documentSetupToolState" data-error="true">{toolIssueLabel(state.issue, t)}</div>
  if (state.stage === 'planning' || state.stage === 'compiling') return <div className="documentSetupToolState"><span className="mathEditorSpinner" />{t('documentSetup.compiling')}</div>
  return <div className="documentSetupToolState">{t('documentSetup.empty')}</div>
}

function toolIssueLabel(issue: SourceToolIssue, t: ReturnType<typeof useI18n>['t']): string {
  if (issue.code === 'no-target') return t('documentSetup.noTarget')
  if (issue.code === 'finish-lens') return t('documentSetup.finishLens')
  if (issue.code === 'stale') return t('documentSetup.stale')
  if (issue.code === 'compile') return `${t('documentSetup.compileFailed')} ${issue.detail}`
  return t('documentSetup.compileFailed')
}
