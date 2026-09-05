import { useEffect, useRef, useState, type JSX } from 'react'
import type { MathConversionMode, MathPlacement } from '@tylina/document-intelligence'
import type { MathfieldElement } from 'mathlive'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconMathFunction from '@tabler/icons-react/dist/esm/icons/IconMathFunction.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs,
  FormulaConversionSelect
} from '../editor-tools/preview-controls'

interface MathfieldAdapter extends HTMLElement {
  value: string
  focus(options?: FocusOptions): void
}

type CreateMathfield = () => Promise<MathfieldAdapter>

export function MathEditorModal({
  isOpen,
  state,
  latex,
  placement,
  mathConversionMode,
  previewOnBlankDocument,
  onLatexChange,
  onPlacementChange,
  onMathConversionModeChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onInsert,
  createMathfield = createProductionMathfield
}: {
  isOpen: boolean
  state: SourceToolState
  latex: string
  placement: MathPlacement
  mathConversionMode: MathConversionMode
  previewOnBlankDocument: boolean
  onLatexChange(value: string): void
  onPlacementChange(value: MathPlacement): void
  onMathConversionModeChange(value: MathConversionMode): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onInsert(): void
  createMathfield?: CreateMathfield
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

  useEffect(() => {
    if (!isOpen) {
      hideMathVirtualKeyboard()
      return
    }
    setResultView('preview')
    return hideMathVirtualKeyboard
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div className="editorToolOverlay mathEditorOverlay" role="presentation">
      <section
        className="editorToolWindow mathEditorTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="math-editor-title"
      >
        <header className="editorToolHeader">
          <span><IconMathFunction size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="math-editor-title">{t('mathEditor.title')}</h2>
            <p>{t('mathEditor.subtitle')}</p>
          </div>
          <button
            type="button"
            aria-label={`${t('common.close')} ${t('mathEditor.title')}`}
            disabled={state.stage === 'inserting'}
            onClick={onClose}
          >
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="mathEditorBody">
          <section className="mathEditorInputPane">
            <div className="mathEditorOptions">
              <div className="mathEditorPlacement" role="group" aria-label={t('menu.math')}>
                {(['inline', 'display'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-active={placement === value ? 'true' : undefined}
                    aria-pressed={placement === value}
                    onClick={() => onPlacementChange(value)}
                  >
                    {t(value === 'inline' ? 'mathEditor.inline' : 'mathEditor.display')}
                  </button>
                ))}
              </div>
              <FormulaConversionSelect
                value={mathConversionMode}
                onChange={onMathConversionModeChange}
              />
            </div>
            <MathLiveField
              value={latex}
              ariaLabel={t('mathEditor.title')}
              createMathfield={createMathfield}
              onChange={onLatexChange}
            />
            <label className="mathEditorLatexSource">
              <span>{t('mathEditor.latex')}</span>
              <textarea
                value={latex}
                rows={4}
                spellCheck={false}
                onChange={(event) => onLatexChange(event.currentTarget.value)}
              />
            </label>
          </section>

          <aside className="mathEditorPreviewPane editorToolResultPane">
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
              <MathPreview state={state} />
            ) : (
              <pre className="mathEditorGeneratedSource editorToolGeneratedSource" role="tabpanel">
                {state.draft?.replacement ?? ''}
              </pre>
            )}
          </aside>
        </div>

        <footer className="mathEditorFooter">
          <MathEditorIssue issue={state.issue} />
          <button
            className="isPrimary"
            type="button"
            disabled={
              !latex.trim() ||
              state.stage === 'error' ||
              state.stage === 'inserting'
            }
            onClick={onInsert}
          >
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting'
              ? t('mathEditor.inserting')
              : t('mathEditor.insert')}
          </button>
        </footer>
      </section>
    </div>
  )
}

function MathLiveField({
  value,
  ariaLabel,
  createMathfield,
  onChange
}: {
  value: string
  ariaLabel: string
  createMathfield: CreateMathfield
  onChange(value: string): void
}): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<MathfieldAdapter | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    let disposed = false
    let field: MathfieldAdapter | null = null
    void createMathfield().then((created) => {
      if (disposed || !hostRef.current) return
      field = created
      fieldRef.current = created
      created.value = value
      created.setAttribute('aria-label', ariaLabel)
      const handleInput = (): void => onChangeRef.current(created.value)
      created.addEventListener('input', handleInput)
      created.dataset.tylinaInputListener = 'true'
      hostRef.current.replaceChildren(created)
      window.requestAnimationFrame(() => created.focus({ preventScroll: true }))
    })
    return () => {
      disposed = true
      if (field) field.remove()
      fieldRef.current = null
    }
  }, [ariaLabel, createMathfield])

  useEffect(() => {
    const field = fieldRef.current
    if (field && field.value !== value) field.value = value
  }, [value])

  return <div className="mathEditorMathfieldHost" ref={hostRef} />
}

async function createProductionMathfield(): Promise<MathfieldAdapter> {
  const { MathfieldElement } = await import('mathlive')
  MathfieldElement.soundsDirectory = null
  const field = new MathfieldElement() as MathfieldElement & MathfieldAdapter
  field.mathVirtualKeyboardPolicy = 'manual'
  field.smartFence = true
  field.smartMode = false
  field.removeExtraneousParentheses = false
  return field
}

function MathPreview({ state }: { state: SourceToolState }): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <EditorToolPreviewPages
        className="mathEditorPreviewPages"
        label={t('mathEditor.preview')}
        pages={state.pages}
      />
    )
  }
  if (state.stage === 'planning' || state.stage === 'compiling') {
    return <MathToolState text={t('mathEditor.compiling')} busy />
  }
  if (state.issue) {
    return <MathToolState text={issueLabel(state.issue, t)} error />
  }
  return <MathToolState text={t('mathEditor.empty')} />
}

function hideMathVirtualKeyboard(): void {
  const keyboard = (window as Window & {
    mathVirtualKeyboard?: { hide(options?: { animate?: boolean }): void }
  }).mathVirtualKeyboard
  keyboard?.hide({ animate: false })
}

function MathEditorIssue({ issue }: { issue: SourceToolIssue | null }): JSX.Element | null {
  const { t } = useI18n()
  if (!issue) return null
  return <p className="mathEditorIssue">{issueLabel(issue, t)}</p>
}

function MathToolState({
  text,
  busy = false,
  error = false
}: {
  text: string
  busy?: boolean
  error?: boolean
}): JSX.Element {
  return (
    <div className="mathEditorToolState" data-error={error ? 'true' : undefined}>
      {busy ? <span className="mathEditorSpinner" aria-hidden="true" /> : null}
      <span>{text}</span>
    </div>
  )
}

function issueLabel(
  issue: SourceToolIssue,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (issue.code === 'no-target') return t('mathEditor.noTarget')
  if (issue.code === 'finish-lens') return t('mathEditor.finishLens')
  if (issue.code === 'stale') return t('mathEditor.stale')
  if (issue.code === 'compile') return `${t('mathEditor.compileFailed')} ${issue.detail}`
  return t('mathEditor.compileFailed')
}
