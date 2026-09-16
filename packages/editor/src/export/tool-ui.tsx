import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconBrandHtml5 from '@tabler/icons-react/dist/esm/icons/IconBrandHtml5.mjs'
import IconBraces from '@tabler/icons-react/dist/esm/icons/IconBraces.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconDownload from '@tabler/icons-react/dist/esm/icons/IconDownload.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconFileCode from '@tabler/icons-react/dist/esm/icons/IconFileCode.mjs'
import IconFileTypePdf from '@tabler/icons-react/dist/esm/icons/IconFileTypePdf.mjs'
import IconFileTypePpt from '@tabler/icons-react/dist/esm/icons/IconFileTypePpt.mjs'
import IconFileTypePng from '@tabler/icons-react/dist/esm/icons/IconFileTypePng.mjs'
import IconFileTypeSvg from '@tabler/icons-react/dist/esm/icons/IconFileTypeSvg.mjs'
import IconFileTypeTxt from '@tabler/icons-react/dist/esm/icons/IconFileTypeTxt.mjs'
import IconFolderOpen from '@tabler/icons-react/dist/esm/icons/IconFolderOpen.mjs'
import IconMarkdown from '@tabler/icons-react/dist/esm/icons/IconMarkdown.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import type {
  ExportDestination,
  WriteExportResultResponse
} from '@tylina/editor-host/export'
import type { ExportPreview } from './execution'
import {
  canRenderExportTextPreview,
  createRenderedExportTextDocument
} from './text-preview'
import {
  EXPORT_FORMATS,
  createDefaultExportSettings,
  getExportFormatDefinition,
  isPagedFileExport,
  validateExportSettings,
  type ExportSettings
} from './model'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'

type ExportRailFormatId = ExportSettings['format'] | 'pptx'

interface ExportRailFormat {
  id: ExportRailFormatId
  label: string
  format: ExportSettings['format']
}

const EXPORT_RAIL_FORMATS = EXPORT_FORMATS.flatMap<ExportRailFormat>((format) => {
  if (format.id === 'pptx-editable') return []
  if (format.id === 'pptx-visual') {
    return [{ id: 'pptx', label: 'PPTX', format: 'pptx-editable' }]
  }
  return [{ id: format.id, label: format.label, format: format.id }]
})

export function ExportToolModal({
  delivery = 'filesystem',
  isOpen,
  onClose,
  onChooseDestination,
  onExport,
  onPreview
}: {
  delivery?: 'download' | 'filesystem'
  isOpen: boolean
  onClose: () => void
  onChooseDestination: (settings: ExportSettings) => Promise<ExportDestination | null>
  onExport: (
    settings: ExportSettings,
    destination: ExportDestination | null,
    reveal: boolean,
    signal?: AbortSignal
  ) => Promise<WriteExportResultResponse>
  onPreview: (settings: ExportSettings, signal?: AbortSignal) => Promise<ExportPreview>
}): JSX.Element | null {
  const { t } = useI18n()
  const [settings, setSettings] = useState(() => createDefaultExportSettings())
  const [destination, setDestination] = useState<ExportDestination | null>(null)
  const [reveal, setReveal] = useState(true)
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'running' }
    | { kind: 'success'; count: number }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' })
  const dialog = useRef<HTMLElement>(null)
  useDialogFocus(isOpen, dialog, () => { if (status.kind !== 'running') onClose() })
  const [previewState, setPreviewState] = useState<ExportPreviewState>({ kind: 'idle' })
  const previewRequestRef = useRef(0)
  const exportAbortRef = useRef<AbortController | null>(null)
  const onPreviewRef = useRef(onPreview)
  onPreviewRef.current = onPreview
  const validationErrors = localizeExportValidationErrors(
    validateExportSettings(settings),
    t
  )
  const hasValidationError = Object.keys(validationErrors).length > 0

  useEffect(() => {
    const requestId = ++previewRequestRef.current
    if (!isOpen) {
      setPreviewState({ kind: 'idle' })
      return
    }
    if (Object.keys(validateExportSettings(settings)).length > 0) {
      setPreviewState({ kind: 'idle' })
      return
    }

    setPreviewState((current) => ({
      kind: 'loading',
      format: settings.format,
      previous:
        current.kind === 'ready' && current.format === settings.format
          ? current.preview
          : current.kind === 'loading' && current.format === settings.format
            ? current.previous
            : undefined
    }))
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => {
      void onPreviewRef
        .current(settings, controller.signal)
        .then((preview) => {
          if (previewRequestRef.current === requestId && !controller.signal.aborted) {
            setPreviewState({ kind: 'ready', format: settings.format, preview })
          }
        })
        .catch((error) => {
          if (previewRequestRef.current === requestId && !controller.signal.aborted) {
            setPreviewState({
              kind: 'error',
              format: settings.format,
              message: createErrorMessage(error, t('export.failed'))
            })
          }
        })
    }, 220)

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort(new DOMException('Export preview changed', 'AbortError'))
    }
  }, [isOpen, settings])

  useEffect(() => () => {
    exportAbortRef.current?.abort(new DOMException('Export tool closed', 'AbortError'))
  }, [])

  if (!isOpen) {
    return null
  }

  const definition = getExportFormatDefinition(settings.format)
  const presentationFormat = isPptxFormat(settings.format)
  const formatLabel = presentationFormat ? 'PPTX' : definition.label

  return (
    <div className="exportToolBackdrop" data-testid="export-tool-backdrop">
      <section
        className="exportTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-tool-title"
        ref={dialog}
        tabIndex={-1}
      >
        <header className="exportToolHeader">
          <div>
            <h2 id="export-tool-title">{t('export.title')}</h2>
            <span>{formatLabel}</span>
          </div>
          <button
            className="exportToolIconButton"
            type="button"
            title={t('common.close')}
            aria-label={t('export.close')}
            disabled={status.kind === 'running'}
            onClick={onClose}
          >
            <IconX size={19} stroke={1.8} />
          </button>
        </header>

        <div
          className="exportToolBody"
          aria-busy={status.kind === 'running'}
          inert={status.kind === 'running'}
        >
          <nav className="exportFormatRail" aria-label={t('export.format')}>
            {EXPORT_RAIL_FORMATS.map((format) => (
              <button
                key={format.id}
                className={format.id === 'pptx'
                  ? presentationFormat ? 'isActive' : undefined
                  : settings.format === format.id ? 'isActive' : undefined}
                type="button"
                data-export-format={format.id}
                onClick={() => {
                  applySettingsPatch({
                    format: format.id === 'pptx' && presentationFormat
                      ? settings.format
                      : format.format
                  })
                  setDestination(null)
                }}
              >
                <ExportFormatIcon format={format.id} />
                <span>{format.label}</span>
              </button>
            ))}
          </nav>

          <div className="exportOptionsPane">
            <div className="exportOptionsHeading">
              <div>
                <h3>{formatLabel}</h3>
                <span>.{definition.extension}</span>
              </div>
              <p>{presentationFormat
                ? t('export.pptxDescription')
                : definition.description}</p>
            </div>
            <div className="exportOptionsScroll">
              <ExportFormatOptions
                externalAssets={delivery !== 'download'}
                settings={settings}
                errors={validationErrors}
                onChange={applySettingsPatch}
              />
            </div>
          </div>
          <ExportPreviewPane state={previewState} format={settings.format} />
        </div>

        <footer className="exportToolFooter">
          {delivery === 'download' ? <p className="exportDownloadDestination">{t(
            isPagedFileExport(settings)
              ? 'export.browserDownloadPages'
              : 'export.browserDownload'
          )}</p> : <div className="exportDestination">
            <button
              type="button"
              data-export-action="destination"
              disabled={status.kind === 'running'}
              onClick={() => void handleChooseDestination()}
            >
              <IconFolderOpen size={18} stroke={1.8} />
              <span>{t('export.destination')}</span>
            </button>
            <span className="exportDestinationPath" title={destination?.path}>
              {destination?.path ?? t('export.sameFolder')}
            </span>
          </div>}
          <div className="exportToolActions">
            {delivery !== 'download' && <label className="exportRevealToggle">
              <input
                type="checkbox"
                checked={reveal}
                onChange={(event) => setReveal(event.currentTarget.checked)}
              />
              <span>{t('export.reveal')}</span>
            </label>}
            <ExportStatus status={status} />
            <button
              className="exportRunButton"
              type="button"
              data-export-action="run"
              disabled={status.kind !== 'running' && hasValidationError}
              onClick={() => {
                if (status.kind === 'running') cancelExport()
                else void handleExport()
              }}
            >
              {status.kind === 'running' ? (
                <IconX size={18} stroke={1.9} />
              ) : (
                <IconDownload size={18} stroke={1.9} />
              )}
              <span>{status.kind === 'running'
                ? t('common.cancel')
                : t(delivery === 'download' ? 'export.download' : 'export.run')}</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  )

  async function handleChooseDestination(): Promise<void> {
    try {
      const nextDestination = await onChooseDestination(settings)
      if (nextDestination) {
        setDestination(nextDestination)
      }
    } catch (error) {
      setStatus({ kind: 'error', message: createErrorMessage(error, t('export.failed')) })
    }
  }

  function applySettingsPatch(patch: Partial<ExportSettings>): void {
    previewRequestRef.current += 1
    setSettings((current) => ({ ...current, ...patch }))
    setStatus({ kind: 'idle' })
  }

  async function handleExport(): Promise<void> {
    const controller = new AbortController()
    exportAbortRef.current = controller
    setStatus({ kind: 'running' })
    try {
      const result = await onExport(settings, destination, reveal, controller.signal)
      if (controller.signal.aborted) return
      setStatus({ kind: 'success', count: result.paths.length })
    } catch (error) {
      if (controller.signal.aborted) return
      setStatus({ kind: 'error', message: createErrorMessage(error, t('export.failed')) })
    } finally {
      if (exportAbortRef.current === controller) exportAbortRef.current = null
    }
  }

  function cancelExport(): void {
    exportAbortRef.current?.abort(new DOMException('Presentation export cancelled', 'AbortError'))
    exportAbortRef.current = null
    setStatus({ kind: 'idle' })
  }
}

function ExportPreviewPane({
  state,
  format
}: {
  state: ExportPreviewState
  format: ExportSettings['format']
}): JSX.Element {
  const { t } = useI18n()
  const [textView, setTextView] = useState<'preview' | 'source'>('preview')
  const canRenderText = canRenderExportTextPreview(format)
  const preview =
    state.kind === 'ready'
      ? state.preview
      : state.kind === 'loading'
        ? state.previous
        : undefined
  const pageCount =
    preview?.kind === 'pages'
      ? preview.pages.length
      : null
  const renderedTextDocument =
    preview?.kind === 'text' && canRenderText
      ? createRenderedExportTextDocument({ format, source: preview.text })
      : null
  const activeTextView = canRenderText ? textView : 'source'
  return (
    <aside className="exportPreviewPane" aria-label={t('export.preview')}>
      <div className="exportPreviewHeading">
        {preview?.kind === 'text' ? (
          <div className="exportTextViewTabs" role="tablist" aria-label={t('export.textView')}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTextView === 'preview'}
              data-active={activeTextView === 'preview' ? 'true' : undefined}
              disabled={!canRenderText}
              onClick={() => setTextView('preview')}
            >
              <IconEye size={14} stroke={1.7} />
              {t('export.preview')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTextView === 'source'}
              data-active={activeTextView === 'source' ? 'true' : undefined}
              onClick={() => setTextView('source')}
            >
              <IconFileCode size={14} stroke={1.7} />
              {t('export.source')}
            </button>
          </div>
        ) : (
          <h3>{t('export.preview')}</h3>
        )}
        {state.kind === 'loading' && preview ? (
          <span>{t('export.updating')}</span>
        ) : pageCount !== null ? (
          <span>{t('export.pageCount', { count: pageCount })}</span>
        ) : null}
      </div>
      <div
        className={`exportPreviewContent${renderedTextDocument && activeTextView === 'preview' ? ' hasRenderedDocument' : ''}`}
      >
        {preview?.kind === 'text' && preview.warnings?.length ? (
          <div className="exportTextWarnings" role="status">
            <IconAlertCircle size={16} stroke={1.7} />
            <ul>{preview.warnings.map((warning, index) => (
              <li key={`${index}:${warning}`}>{warning}</li>
            ))}</ul>
          </div>
        ) : null}
        {preview?.kind === 'pages' ? (
          <>
            {preview.presentation ? (
              <PresentationPreviewSummary presentation={preview.presentation} />
            ) : null}
            <div className="exportPreviewPages">
              {preview.pages.map((page) => (
                <figure key={page.pageNumber} data-export-preview-page={page.pageNumber}>
                  <img src={page.imageData} alt={`${t('export.preview')} ${page.pageNumber}`} />
                  <figcaption>{page.pageNumber}</figcaption>
                </figure>
              ))}
            </div>
          </>
        ) : preview?.kind === 'text' && activeTextView === 'preview' && renderedTextDocument ? (
          <iframe
            className="exportRenderedTextPreview"
            title={t('export.previewTitle', { format })}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={renderedTextDocument}
          />
        ) : preview?.kind === 'text' ? (
          <pre className="exportTextPreview">{preview.text}</pre>
        ) : state.kind === 'loading' ? (
          <div className="exportPreviewLoading" role="status">
            <span className="exportPreviewSpinner" aria-hidden="true" />
            <span>{t('export.rendering')}</span>
          </div>
        ) : state.kind === 'error' ? (
          <div className="exportPreviewError" role="status" title={state.message}>
            <IconAlertCircle size={18} stroke={1.7} />
            <span>{state.message}</span>
          </div>
        ) : (
          <div className="exportPreviewEmpty">{t('export.unavailable')}</div>
        )}
      </div>
    </aside>
  )
}

function PresentationPreviewSummary({
  presentation
}: {
  presentation: NonNullable<Extract<ExportPreview, { kind: 'pages' }>['presentation']>
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="exportPresentationSummary" data-presentation-mode={presentation.mode}>
      <strong>
        {presentation.mode === 'visual'
          ? t('export.pptxVisualPreview')
          : t('export.pptxEditableCounts', {
              editable: presentation.editableTextCount,
              shapes: presentation.editableShapeCount,
              links: presentation.editableLinkCount,
              fallback: presentation.fallbackTextCount,
              shapeFallback: presentation.fallbackShapeCount
            })}
      </strong>
      {presentation.warnings.length > 0 ? (
        <ul>
          {presentation.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      ) : null}
    </div>
  )
}

type ExportPreviewState =
  | { kind: 'idle' }
  | {
      kind: 'loading'
      format: ExportSettings['format']
      previous?: ExportPreview
    }
  | { kind: 'ready'; format: ExportSettings['format']; preview: ExportPreview }
  | { kind: 'error'; format: ExportSettings['format']; message: string }

function ExportFormatOptions({
  externalAssets,
  settings,
  errors,
  onChange
}: {
  externalAssets: boolean
  settings: ExportSettings
  errors: Partial<Record<keyof ExportSettings, string>>
  onChange: (patch: Partial<ExportSettings>) => void
}): JSX.Element {
  const { t } = useI18n()
  switch (settings.format) {
    case 'pdf':
      return (
        <>
          <PageRangeField settings={settings} error={errors.pages} onChange={onChange} />
          <Field label={t('export.pdfVersion')}>
            <select
              value={settings.pdfVersion}
              onChange={(event) => onChange({ pdfVersion: event.currentTarget.value })}
            >
              <option value="">{t('export.automatic')}</option>
              {['1.4', '1.5', '1.6', '1.7', '2.0'].map((version) => (
                <option key={version} value={version}>PDF {version}</option>
              ))}
            </select>
          </Field>
          <Field label={t('export.conformance')}>
            <select
              value={settings.pdfValidator}
              onChange={(event) => onChange({ pdfValidator: event.currentTarget.value })}
            >
              <option value="">{t('export.none')}</option>
              {PDF_VALIDATORS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label={t('export.creationTimestamp')} error={errors.creationTimestamp}>
            <input
              type="text"
              inputMode="numeric"
              placeholder={t('export.currentTime')}
              value={settings.creationTimestamp}
              onChange={(event) => onChange({ creationTimestamp: event.currentTarget.value })}
            />
          </Field>
          <Toggle
            label={t('export.taggedPdf')}
            checked={settings.includePdfTags}
            onChange={(checked) => onChange({ includePdfTags: checked })}
          />
        </>
      )
    case 'png':
    case 'svg':
      return (
        <>
          <PageRangeField settings={settings} error={errors.pages} onChange={onChange} />
          <Toggle
            label={t('export.mergePages')}
            checked={settings.mergePages}
            onChange={(checked) => onChange({ mergePages: checked })}
          />
          {settings.mergePages ? (
            <Field label={t('export.pageGap')} error={errors.pageGap}>
              <input
                type="text"
                value={settings.pageGap}
                onChange={(event) => onChange({ pageGap: event.currentTarget.value })}
              />
            </Field>
          ) : (
            <Field label={t('export.pagePattern')}>
              <input
                type="text"
                placeholder="document-{0p}"
                value={settings.pageNumberTemplate}
                onChange={(event) => onChange({ pageNumberTemplate: event.currentTarget.value })}
              />
            </Field>
          )}
          {settings.format === 'png' ? (
            <>
              <Field label={t('export.resolution')} suffix="PPI" error={errors.ppi}>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={settings.ppi}
                  onChange={(event) => onChange({ ppi: Number(event.currentTarget.value) })}
                />
              </Field>
              <Field label={t('export.background')}>
                <div className="exportColorControl">
                  <input
                    type="color"
                    value={settings.fill}
                    onChange={(event) => onChange({ fill: event.currentTarget.value })}
                  />
                  <input
                    type="text"
                    value={settings.fill}
                    onChange={(event) => onChange({ fill: event.currentTarget.value })}
                  />
                </div>
              </Field>
            </>
          ) : null}
        </>
      )
    case 'pptx-visual':
    case 'pptx-editable':
      return (
        <>
          <Field label={t('export.pptxMode')}>
            <select
              data-export-pptx-mode
              value={settings.format === 'pptx-visual' ? 'visual' : 'editable'}
              onChange={(event) => onChange({
                format: event.currentTarget.value === 'editable'
                  ? 'pptx-editable'
                  : 'pptx-visual'
              })}
            >
              <option value="editable">{t('export.pptxModeEditable')}</option>
              <option value="visual">{t('export.pptxModeVisual')}</option>
            </select>
          </Field>
          <PageRangeField settings={settings} error={errors.pages} onChange={onChange} />
          {settings.format === 'pptx-visual' ? (
            <Field label={t('export.resolution')} suffix="PPI" error={errors.ppi}>
              <input
                type="number"
                min="1"
                step="1"
                value={settings.ppi}
                onChange={(event) => onChange({ ppi: Number(event.currentTarget.value) })}
              />
            </Field>
          ) : null}
          <ExportNotice text={t(settings.format === 'pptx-visual'
            ? 'export.pptxVisualNotice'
            : 'export.pptxEditableNotice')} />
        </>
      )
    case 'markdown':
    case 'tex':
      return (
        <>
          <Field label={t('export.processor')}>
            <input
              type="text"
              placeholder={t('export.optionalProcessor')}
              value={settings.processor}
              onChange={(event) => onChange({ processor: event.currentTarget.value })}
            />
          </Field>
          {externalAssets && <Field label={t('export.assetsPath')}>
            <input
              type="text"
              placeholder={t('export.optionalAssetsPath')}
              value={settings.assetsPath}
              onChange={(event) => onChange({ assetsPath: event.currentTarget.value })}
            />
          </Field>}
        </>
      )
    case 'query':
      return (
        <>
          <Field label={t('export.selector')} error={errors.querySelector}>
            <input
              type="text"
              value={settings.querySelector}
              onChange={(event) => onChange({ querySelector: event.currentTarget.value })}
            />
          </Field>
          <Field label={t('export.field')}>
            <input
              type="text"
              placeholder={t('export.allFields')}
              value={settings.queryField}
              onChange={(event) => onChange({ queryField: event.currentTarget.value })}
            />
          </Field>
          <Field label={t('export.output')}>
            <select
              value={settings.queryFormat}
              onChange={(event) => {
                const format = event.currentTarget.value as 'json' | 'yaml'
                onChange({ queryFormat: format, queryOutputExtension: format })
              }}
            >
              <option value="json">JSON</option>
              <option value="yaml">YAML</option>
            </select>
          </Field>
          <Field label={t('export.extension')} error={errors.queryOutputExtension}>
            <input
              type="text"
              value={settings.queryOutputExtension}
              onChange={(event) => onChange({ queryOutputExtension: event.currentTarget.value })}
            />
          </Field>
          <Toggle
            label={t('export.pretty')}
            checked={settings.queryPretty}
            onChange={(checked) => onChange({ queryPretty: checked })}
          />
          <Toggle
            label={t('export.strict')}
            checked={settings.queryStrict}
            onChange={(checked) => onChange({ queryStrict: checked })}
          />
          <Toggle
            label={t('export.firstOnly')}
            checked={settings.queryOne}
            onChange={(checked) => onChange({ queryOne: checked })}
          />
        </>
      )
    case 'eval':
      return (
        <>
          <Field label={t('export.evalExpression')} error={errors.evalExpression}>
            <textarea
              data-export-eval-expression
              rows={5}
              spellCheck={false}
              value={settings.evalExpression}
              onChange={(event) => onChange({ evalExpression: event.currentTarget.value })}
            />
          </Field>
          <Field label={t('export.output')}>
            <select
              value={settings.evalFormat}
              onChange={(event) => {
                const format = event.currentTarget.value as 'json' | 'yaml'
                onChange({ evalFormat: format, evalOutputExtension: format })
              }}
            >
              <option value="json">JSON</option>
              <option value="yaml">YAML</option>
            </select>
          </Field>
          <Field label={t('export.extension')} error={errors.evalOutputExtension}>
            <input
              type="text"
              value={settings.evalOutputExtension}
              onChange={(event) => onChange({ evalOutputExtension: event.currentTarget.value })}
            />
          </Field>
          {settings.evalFormat === 'json' ? (
            <Toggle
              label={t('export.pretty')}
              checked={settings.evalPretty}
              onChange={(checked) => onChange({ evalPretty: checked })}
            />
          ) : null}
          <ExportNotice text={t('export.evalNotice')} />
        </>
      )
    case 'html':
    case 'text':
      return <div className="exportNoOptions">{t('export.noOptions')}</div>
  }
}

function ExportNotice({ text }: { text: string }): JSX.Element {
  return (
    <div className="exportNotice" role="note">
      <IconAlertCircle size={17} stroke={1.7} />
      <span>{text}</span>
    </div>
  )
}

function PageRangeField({
  settings,
  error,
  onChange
}: {
  settings: ExportSettings
  error?: string
  onChange: (patch: Partial<ExportSettings>) => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <Field label={t('export.pages')} error={error}>
      <input
        type="text"
        placeholder={t('export.allPages')}
        value={settings.pages}
        onChange={(event) => onChange({ pages: event.currentTarget.value })}
      />
    </Field>
  )
}

function Field({
  label,
  suffix,
  error,
  children
}: {
  label: string
  suffix?: string
  error?: string
  children: ReactNode
}): JSX.Element {
  return (
    <label className={`exportField${error ? ' hasError' : ''}`}>
      <span>{label}</span>
      <div className="exportFieldControl">
        {children}
        {suffix ? <small>{suffix}</small> : null}
      </div>
      {error ? <em>{error}</em> : null}
    </label>
  )
}

function Toggle({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}): JSX.Element {
  return (
    <label className="exportToggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    </label>
  )
}

function ExportStatus({
  status
}: {
  status:
    | { kind: 'idle' }
    | { kind: 'running' }
    | { kind: 'success'; count: number }
    | { kind: 'error'; message: string }
}): JSX.Element | null {
  const { t } = useI18n()
  if (status.kind === 'success') {
    return (
      <span className="exportStatus isSuccess" role="status">
        <IconCheck size={16} /> {t('export.exportedFiles', { count: status.count })}
      </span>
    )
  }
  if (status.kind === 'error') {
    return (
      <span className="exportStatus isError" role="alert" title={status.message}>
        <IconAlertCircle size={16} /> {status.message}
      </span>
    )
  }
  return null
}

function ExportFormatIcon({ format }: { format: ExportRailFormatId }): JSX.Element {
  const props = { size: 18, stroke: 1.7 }
  switch (format) {
    case 'pdf': return <IconFileTypePdf {...props} />
    case 'png': return <IconFileTypePng {...props} />
    case 'svg': return <IconFileTypeSvg {...props} />
    case 'pptx-visual':
    case 'pptx-editable':
    case 'pptx': return <IconFileTypePpt {...props} />
    case 'html': return <IconBrandHtml5 {...props} />
    case 'markdown': return <IconMarkdown {...props} />
    case 'tex': return <IconFileCode {...props} />
    case 'text': return <IconFileTypeTxt {...props} />
    case 'query': return <IconBraces {...props} />
    case 'eval': return <IconBraces {...props} />
  }
}

function isPptxFormat(format: ExportSettings['format']): boolean {
  return format === 'pptx-visual' || format === 'pptx-editable'
}

function createErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function localizeExportValidationErrors(
  errors: Partial<Record<keyof ExportSettings, string>>,
  t: ReturnType<typeof useI18n>['t']
): Partial<Record<keyof ExportSettings, string>> {
  return {
    ...errors,
    ...(errors.pages ? { pages: t('export.errorPages') } : {}),
    ...(errors.pageGap ? { pageGap: t('export.errorPageGap') } : {}),
    ...(errors.ppi ? { ppi: t('export.errorPpi') } : {}),
    ...(errors.creationTimestamp
      ? { creationTimestamp: t('export.errorTimestamp') }
      : {}),
    ...(errors.querySelector ? { querySelector: t('export.errorSelector') } : {}),
    ...(errors.queryOutputExtension
      ? { queryOutputExtension: t('export.errorExtension') }
      : {}),
    ...(errors.evalExpression
      ? { evalExpression: t('export.errorEvalExpression') }
      : {}),
    ...(errors.evalOutputExtension
      ? { evalOutputExtension: t('export.errorExtension') }
      : {})
  }
}

const PDF_VALIDATORS: Array<[string, string]> = [
  ['a-1b', 'PDF/A-1b'],
  ['a-1a', 'PDF/A-1a'],
  ['a-2b', 'PDF/A-2b'],
  ['a-2u', 'PDF/A-2u'],
  ['a-2a', 'PDF/A-2a'],
  ['a-3b', 'PDF/A-3b'],
  ['a-3u', 'PDF/A-3u'],
  ['a-3a', 'PDF/A-3a'],
  ['a-4', 'PDF/A-4'],
  ['a-4f', 'PDF/A-4f'],
  ['a-4e', 'PDF/A-4e'],
  ['ua-1', 'PDF/UA-1']
]
