import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  IconAlertCircle,
  IconBrandHtml5,
  IconBraces,
  IconCheck,
  IconDownload,
  IconEye,
  IconFileCode,
  IconFileTypePdf,
  IconFileTypePng,
  IconFileTypeSvg,
  IconFileTypeTxt,
  IconFolderOpen,
  IconMarkdown,
  IconX
} from '@tabler/icons-react'

import type {
  ExportDestination,
  WriteExportResultResponse
} from '../../../shared/export'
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

export function ExportToolModal({
  isOpen,
  onClose,
  onChooseDestination,
  onExport,
  onPreview
}: {
  isOpen: boolean
  onClose: () => void
  onChooseDestination: (settings: ExportSettings) => Promise<ExportDestination | null>
  onExport: (
    settings: ExportSettings,
    destination: ExportDestination | null,
    reveal: boolean
  ) => Promise<WriteExportResultResponse>
  onPreview: (settings: ExportSettings) => Promise<ExportPreview>
}): JSX.Element | null {
  const [settings, setSettings] = useState(() => createDefaultExportSettings())
  const [destination, setDestination] = useState<ExportDestination | null>(null)
  const [reveal, setReveal] = useState(true)
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'running' }
    | { kind: 'success'; count: number }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' })
  const [previewState, setPreviewState] = useState<ExportPreviewState>({ kind: 'idle' })
  const previewRequestRef = useRef(0)
  const onPreviewRef = useRef(onPreview)
  onPreviewRef.current = onPreview
  const validationErrors = validateExportSettings(settings)
  const hasValidationError = Object.keys(validationErrors).length > 0

  useEffect(() => {
    if (!isOpen) {
      return
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && status.kind !== 'running') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, status.kind])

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
    const timeoutId = window.setTimeout(() => {
      void onPreviewRef
        .current(settings)
        .then((preview) => {
          if (previewRequestRef.current === requestId) {
            setPreviewState({ kind: 'ready', format: settings.format, preview })
          }
        })
        .catch((error) => {
          if (previewRequestRef.current === requestId) {
            setPreviewState({
              kind: 'error',
              format: settings.format,
              message: createErrorMessage(error)
            })
          }
        })
    }, 220)

    return () => window.clearTimeout(timeoutId)
  }, [isOpen, settings])

  if (!isOpen) {
    return null
  }

  const definition = getExportFormatDefinition(settings.format)

  return (
    <div className="exportToolBackdrop" data-testid="export-tool-backdrop">
      <section
        className="exportTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-tool-title"
      >
        <header className="exportToolHeader">
          <div>
            <h2 id="export-tool-title">Export</h2>
            <span>{definition.label}</span>
          </div>
          <button
            className="exportToolIconButton"
            type="button"
            title="Close"
            aria-label="Close export tool"
            disabled={status.kind === 'running'}
            onClick={onClose}
          >
            <IconX size={19} stroke={1.8} />
          </button>
        </header>

        <div className="exportToolBody">
          <nav className="exportFormatRail" aria-label="Export format">
            {EXPORT_FORMATS.map((format) => (
              <button
                key={format.id}
                className={settings.format === format.id ? 'isActive' : undefined}
                type="button"
                data-export-format={format.id}
                onClick={() => {
                  applySettingsPatch({ format: format.id })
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
              <h3>{definition.label}</h3>
              <span>.{definition.extension}</span>
            </div>
            <div className="exportOptionsScroll">
              <ExportFormatOptions
                settings={settings}
                errors={validationErrors}
                onChange={applySettingsPatch}
              />
            </div>
          </div>
          <ExportPreviewPane state={previewState} format={settings.format} />
        </div>

        <footer className="exportToolFooter">
          <div className="exportDestination">
            <button
              type="button"
              data-export-action="destination"
              disabled={status.kind === 'running'}
              onClick={() => void handleChooseDestination()}
            >
              <IconFolderOpen size={18} stroke={1.8} />
              <span>Destination</span>
            </button>
            <span className="exportDestinationPath" title={destination?.path}>
              {destination?.path ?? 'Same folder as source'}
            </span>
          </div>
          <div className="exportToolActions">
            <label className="exportRevealToggle">
              <input
                type="checkbox"
                checked={reveal}
                onChange={(event) => setReveal(event.currentTarget.checked)}
              />
              <span>Reveal after export</span>
            </label>
            <ExportStatus status={status} />
            <button
              className="exportRunButton"
              type="button"
              data-export-action="run"
              disabled={status.kind === 'running' || hasValidationError}
              onClick={() => void handleExport()}
            >
              {status.kind === 'running' ? (
                <span className="exportSpinner" aria-hidden="true" />
              ) : (
                <IconDownload size={18} stroke={1.9} />
              )}
              <span>{status.kind === 'running' ? 'Exporting' : 'Export'}</span>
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
      setStatus({ kind: 'error', message: createErrorMessage(error) })
    }
  }

  function applySettingsPatch(patch: Partial<ExportSettings>): void {
    previewRequestRef.current += 1
    setSettings((current) => ({ ...current, ...patch }))
    setStatus({ kind: 'idle' })
  }

  async function handleExport(): Promise<void> {
    setStatus({ kind: 'running' })
    try {
      const result = await onExport(settings, destination, reveal)
      setStatus({ kind: 'success', count: result.paths.length })
    } catch (error) {
      setStatus({ kind: 'error', message: createErrorMessage(error) })
    }
  }
}

function ExportPreviewPane({
  state,
  format
}: {
  state: ExportPreviewState
  format: ExportSettings['format']
}): JSX.Element {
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
    <aside className="exportPreviewPane" aria-label="Export preview">
      <div className="exportPreviewHeading">
        {preview?.kind === 'text' ? (
          <div className="exportTextViewTabs" role="tablist" aria-label="Text export view">
            <button
              type="button"
              role="tab"
              aria-selected={activeTextView === 'preview'}
              data-active={activeTextView === 'preview' ? 'true' : undefined}
              disabled={!canRenderText}
              onClick={() => setTextView('preview')}
            >
              <IconEye size={14} stroke={1.7} />
              Preview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTextView === 'source'}
              data-active={activeTextView === 'source' ? 'true' : undefined}
              onClick={() => setTextView('source')}
            >
              <IconFileCode size={14} stroke={1.7} />
              Source
            </button>
          </div>
        ) : (
          <h3>Preview</h3>
        )}
        {state.kind === 'loading' && preview ? (
          <span>Updating</span>
        ) : pageCount !== null ? (
          <span>{pageCount} {pageCount === 1 ? 'page' : 'pages'}</span>
        ) : null}
      </div>
      <div
        className={`exportPreviewContent${renderedTextDocument && activeTextView === 'preview' ? ' hasRenderedDocument' : ''}`}
      >
        {preview?.kind === 'pages' ? (
          <div className="exportPreviewPages">
            {preview.pages.map((page) => (
              <figure key={page.pageNumber} data-export-preview-page={page.pageNumber}>
                <img src={page.imageData} alt={`Export preview page ${page.pageNumber}`} />
                <figcaption>{page.pageNumber}</figcaption>
              </figure>
            ))}
          </div>
        ) : preview?.kind === 'text' && activeTextView === 'preview' && renderedTextDocument ? (
          <iframe
            className="exportRenderedTextPreview"
            title={`${format} export preview`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={renderedTextDocument}
          />
        ) : preview?.kind === 'text' ? (
          <pre className="exportTextPreview">{preview.text}</pre>
        ) : state.kind === 'loading' ? (
          <div className="exportPreviewLoading" role="status">
            <span className="exportPreviewSpinner" aria-hidden="true" />
            <span>Rendering</span>
          </div>
        ) : state.kind === 'error' ? (
          <div className="exportPreviewError" role="status" title={state.message}>
            <IconAlertCircle size={18} stroke={1.7} />
            <span>{state.message}</span>
          </div>
        ) : (
          <div className="exportPreviewEmpty">Preview unavailable</div>
        )}
      </div>
    </aside>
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
  settings,
  errors,
  onChange
}: {
  settings: ExportSettings
  errors: Partial<Record<keyof ExportSettings, string>>
  onChange: (patch: Partial<ExportSettings>) => void
}): JSX.Element {
  switch (settings.format) {
    case 'pdf':
      return (
        <>
          <PageRangeField settings={settings} error={errors.pages} onChange={onChange} />
          <Field label="PDF version">
            <select
              value={settings.pdfVersion}
              onChange={(event) => onChange({ pdfVersion: event.currentTarget.value })}
            >
              <option value="">Automatic</option>
              {['1.4', '1.5', '1.6', '1.7', '2.0'].map((version) => (
                <option key={version} value={version}>PDF {version}</option>
              ))}
            </select>
          </Field>
          <Field label="Conformance">
            <select
              value={settings.pdfValidator}
              onChange={(event) => onChange({ pdfValidator: event.currentTarget.value })}
            >
              <option value="">None</option>
              {PDF_VALIDATORS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label="Creation timestamp" error={errors.creationTimestamp}>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Current time"
              value={settings.creationTimestamp}
              onChange={(event) => onChange({ creationTimestamp: event.currentTarget.value })}
            />
          </Field>
          <Toggle
            label="Tagged PDF"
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
            label="Merge pages"
            checked={settings.mergePages}
            onChange={(checked) => onChange({ mergePages: checked })}
          />
          {settings.mergePages ? (
            <Field label="Page gap" error={errors.pageGap}>
              <input
                type="text"
                value={settings.pageGap}
                onChange={(event) => onChange({ pageGap: event.currentTarget.value })}
              />
            </Field>
          ) : (
            <Field label="Page file pattern">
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
              <Field label="Resolution" suffix="PPI" error={errors.ppi}>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={settings.ppi}
                  onChange={(event) => onChange({ ppi: Number(event.currentTarget.value) })}
                />
              </Field>
              <Field label="Background">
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
    case 'markdown':
    case 'tex':
      return (
        <>
          <Field label="Processor">
            <input
              type="text"
              placeholder="Optional Typst processor"
              value={settings.processor}
              onChange={(event) => onChange({ processor: event.currentTarget.value })}
            />
          </Field>
          <Field label="Assets path">
            <input
              type="text"
              placeholder="Optional relative directory"
              value={settings.assetsPath}
              onChange={(event) => onChange({ assetsPath: event.currentTarget.value })}
            />
          </Field>
        </>
      )
    case 'query':
      return (
        <>
          <Field label="Selector" error={errors.querySelector}>
            <input
              type="text"
              value={settings.querySelector}
              onChange={(event) => onChange({ querySelector: event.currentTarget.value })}
            />
          </Field>
          <Field label="Field">
            <input
              type="text"
              placeholder="All fields"
              value={settings.queryField}
              onChange={(event) => onChange({ queryField: event.currentTarget.value })}
            />
          </Field>
          <Field label="Output">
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
          <Field label="File extension" error={errors.queryOutputExtension}>
            <input
              type="text"
              value={settings.queryOutputExtension}
              onChange={(event) => onChange({ queryOutputExtension: event.currentTarget.value })}
            />
          </Field>
          <Toggle
            label="Pretty print"
            checked={settings.queryPretty}
            onChange={(checked) => onChange({ queryPretty: checked })}
          />
          <Toggle
            label="Strict query"
            checked={settings.queryStrict}
            onChange={(checked) => onChange({ queryStrict: checked })}
          />
          <Toggle
            label="First result only"
            checked={settings.queryOne}
            onChange={(checked) => onChange({ queryOne: checked })}
          />
        </>
      )
    case 'html':
    case 'text':
      return <div className="exportNoOptions">No additional options</div>
  }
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
  return (
    <Field label="Pages" error={error}>
      <input
        type="text"
        placeholder="All pages"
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
  if (status.kind === 'success') {
    return (
      <span className="exportStatus isSuccess" role="status">
        <IconCheck size={16} /> Exported {status.count} {status.count === 1 ? 'file' : 'files'}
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

function ExportFormatIcon({ format }: { format: ExportSettings['format'] }): JSX.Element {
  const props = { size: 18, stroke: 1.7 }
  switch (format) {
    case 'pdf': return <IconFileTypePdf {...props} />
    case 'png': return <IconFileTypePng {...props} />
    case 'svg': return <IconFileTypeSvg {...props} />
    case 'html': return <IconBrandHtml5 {...props} />
    case 'markdown': return <IconMarkdown {...props} />
    case 'tex': return <IconFileCode {...props} />
    case 'text': return <IconFileTypeTxt {...props} />
    case 'query': return <IconBraces {...props} />
  }
}

function createErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Export failed'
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
