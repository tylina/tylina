import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type MutableRefObject
} from 'react'
import IconClipboardText from '@tabler/icons-react/dist/esm/icons/IconClipboardText.mjs'
import IconFileImport from '@tabler/icons-react/dist/esm/icons/IconFileImport.mjs'
import IconFileText from '@tabler/icons-react/dist/esm/icons/IconFileText.mjs'
import IconFolderOpen from '@tabler/icons-react/dist/esm/icons/IconFolderOpen.mjs'
import IconMath from '@tabler/icons-react/dist/esm/icons/IconMath.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { ContentInputFormat, MathConversionMode } from '@tylina/document-intelligence'
import {
  createBundledPdfOcrRuntimeAssets,
  type PdfOcrLanguage,
  type PdfOcrProgress
} from '@tylina/document-formats/ingestion'
import type {
  RenderedSvgPage,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import type {
  WorkspacePreparedResource,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'
import type { AppLocale } from '@tylina/editor-host/locale'
import type { EditorClipboardPayload } from '@tylina/editor-host/clipboard'
import { createEditorClipboardPayload } from '@tylina/editor-host/clipboard-reader'
import { createWorkspacePathRelative, createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { useDialogFocus } from '../app/use-dialog-focus'
import {
  assertContentImportSize,
  readContentImportSourceDocument,
  readContentImportSourceFile,
  useContentImportLoading
} from './input-loading'
import { SourceDocumentReport } from './source-document-report'
import { prepareSourceDocumentResources } from './source-resources'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import {
  createContentImportCandidates,
  resolveDetectedContentFormat,
  resolvePreferredContentFormat,
  type ContentImportCandidates
} from '../clipboard/content-import-model'
import { ContentFormatIcon } from '../clipboard/content-format-icon'
import { finishHtmlToMarkdown, prepareHtmlToMarkdown } from '../clipboard/html-to-markdown'
import { resolveRichClipboardHtml } from '../clipboard/office-rich-text'
import {
  BlankDocumentOption,
  EditorToolResultTabs,
  type EditorToolResultView,
  FormulaConversionSelect
} from '../editor-tools/preview-controls'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import {
  clipboardPayloadForContentImportSource,
  captureDocumentContentImportTarget,
  createBlankContentImportSource,
  createClipboardContentImportSources,
  createFileContentImportSource,
  CONTENT_IMPORT_SOURCE_FORMATS,
  type ContentImportSourceFormat,
  type ContentImportTarget,
  type ContentImportSourceTab
} from './source-model'

type ImportStatus =
  | { kind: 'idle' }
  | { kind: 'converting'; message: string }
  | { kind: 'previewing'; message: string }
  | { kind: 'ready' }
  | { kind: 'error'; message: string }

const EMPTY_PREPARED_RESOURCES: readonly WorkspacePreparedResource[] = []

type ContentImportToolCandidates = ContentImportCandidates & Record<'mathml', string | null>

const FORMAT_LABELS: Record<ContentImportSourceFormat, string> = {
  plain: 'Plain Text',
  markdown: 'Markdown',
  typst: 'Typst',
  html: 'HTML',
  tex: 'TeX',
  mathml: 'MathML'
}

function ContentImportFormatIcon({
  format,
  size,
  stroke
}: {
  format: ContentImportSourceFormat
  size: number
  stroke: number
}): JSX.Element {
  if (format === 'mathml') return <IconMath size={size} stroke={stroke} />
  return <ContentFormatIcon format={format} size={size} stroke={stroke} />
}

function isCoreContentInputFormat(
  format: ContentImportSourceFormat
): format is ContentInputFormat {
  return format !== 'mathml'
}

interface ContentImportCopy {
  title: string
  subtitle: string
  close: string
  chooseFile: string
  pasteClipboard: string
  sources: string
  newSource: string
  closeSource: (name: string) => string
  untitledSource: string
  format: string
  autoFormat: string
  sourcePlaceholder: string
  sourceInput: string
  typstResult: string
  empty: string
  converting: string
  compiling: string
  unavailable: (format: string) => string
  insertAt: (path: string) => string
  noTarget: string
  insertFailed: string
  cancel: string
  insert: string
}

const COPY: Record<AppLocale, ContentImportCopy> = {
  en: {
    title: 'Import Content',
    subtitle: 'Convert text, PDF, Word, PowerPoint, or Excel into source-backed Typst and preview it here.',
    close: 'Close',
    chooseFile: 'Choose file',
    pasteClipboard: 'Paste clipboard contents',
    sources: 'Sources',
    newSource: 'New source',
    closeSource: (name) => `Close ${name}`,
    untitledSource: 'Untitled',
    format: 'Format',
    autoFormat: 'Auto',
    sourcePlaceholder: 'Paste text or choose Markdown, Typst, HTML, TeX, PDF, Word, PowerPoint, or Excel…',
    sourceInput: 'Content to import',
    typstResult: 'Typst import result',
    empty: 'Choose a file or enter content to preview.',
    converting: 'Converting with the selected source parser…',
    compiling: 'Compiling Typst preview…',
    unavailable: (format) => `This source could not be interpreted as ${format}.`,
    insertAt: (path) => `Insert at ${path}`,
    noTarget: 'Choose a Document, Source, or Preamble caret or selection first.',
    insertFailed: 'The captured target changed or cannot accept this imported result.',
    cancel: 'Cancel',
    insert: 'Insert'
  },
  'zh-CN': {
    title: '导入内容',
    subtitle: '将文本、PDF、Word、PowerPoint 或 Excel 转换为以源码为准的 Typst，并在此真实预览。',
    close: '关闭',
    chooseFile: '选择文件',
    pasteClipboard: '粘贴全部剪贴板内容',
    sources: '来源',
    newSource: '新建来源',
    closeSource: (name) => `关闭 ${name}`,
    untitledSource: '未命名',
    format: '格式',
    autoFormat: '自动识别',
    sourcePlaceholder: '粘贴文本，或选择 Markdown、Typst、HTML、TeX、PDF、Word、PowerPoint、Excel…',
    sourceInput: '要导入的内容',
    typstResult: 'Typst 导入结果',
    empty: '选择文件或输入内容后即可预览。',
    converting: '正在使用所选源格式解析器转换…',
    compiling: '正在编译 Typst 预览…',
    unavailable: (format) => `无法将当前内容按 ${format} 解析。`,
    insertAt: (path) => `插入到 ${path}`,
    noTarget: '请先在 Document、Source 或 Preamble 中选择光标或选区。',
    insertFailed: '捕获的编辑位置已变化，或当前编辑面无法接收这个导入结果。',
    cancel: '取消',
    insert: '插入'
  }
}

export function ContentImportTool({
  state,
  target,
  documentIntelligence,
  workspacePersistence,
  locale,
  mathConversionMode = 'native-typst',
  onMathConversionModeChange = () => undefined,
  readClipboard,
  onClose,
  onInsert
}: {
  state: EditorState
  target?: ContentImportTarget | null
  documentIntelligence: TylinaApi['documentIntelligence']
  workspacePersistence?: WorkspacePersistenceApi
  locale: AppLocale
  mathConversionMode?: MathConversionMode
  onMathConversionModeChange?(mode: MathConversionMode): void
  readClipboard?: (eventPayload?: EditorClipboardPayload) => Promise<EditorClipboardPayload>
  onClose(): void
  onInsert(source: string, resources: readonly WorkspacePreparedResource[]): boolean
}): JSX.Element {
  const copy = COPY[locale]
  const dialogRef = useRef<HTMLElement>(null)
  useDialogFocus(true, dialogRef, onClose)
  const sourceLoading = useContentImportLoading(state.workspace.rootPath)
  const insertionTarget = useMemo(
    () => target === undefined ? captureDocumentContentImportTarget(state) : target,
    [
      target,
      state.selectedSourceRange,
      state.workspace.files,
      state.workspace.sourceRevision
    ]
  )
  const sourceSequenceRef = useRef(1)
  const [sources, setSources] = useState<ContentImportSourceTab[]>(() => [
    createBlankContentImportSource({ id: 'source-0', label: copy.untitledSource })
  ])
  const [activeSourceId, setActiveSourceId] = useState('source-0')
  const [detectedFormat, setDetectedFormat] = useState<ContentImportSourceFormat | null>(null)
  const [selectedFormat, setSelectedFormat] = useState<ContentImportSourceFormat>('plain')
  const [prepared, setPrepared] = useState<{ context: object; candidates: ContentImportToolCandidates } | null>(null)
  const [readyPreview, setReadyPreview] = useState<{ candidates: ContentImportToolCandidates; format: ContentImportSourceFormat;
    state: EditorState; target: ContentImportTarget; blank: boolean } | null>(null)
  const [status, setStatus] = useState<ImportStatus>({ kind: 'idle' })
  const [previewPages, setPreviewPages] = useState<RenderedSvgPage[]>([])
  const [resultView, setResultView] = useState<EditorToolResultView>('preview')
  const [previewOnBlankDocument, setPreviewOnBlankDocument] = useState(false)
  const candidateGenerationRef = useRef(0)
  const previewGenerationRef = useRef(0)
  const ownedImagesRef = useRef<WorkspacePreparedResource[]>([])
  const binarySourcesRef = useRef(new Map<string, { name: string; bytes: Uint8Array<ArrayBuffer> }>())
  const [ocrLanguages, setOcrLanguages] = useState<PdfOcrLanguage[]>(() =>
    locale === 'zh-CN' ? ['chi_sim', 'eng'] : ['eng']
  )
  const [ocrProgress, setOcrProgress] = useState<{
    sourceId: string
    value: PdfOcrProgress
  } | null>(null)
  const activeSource = useMemo(
    () => sources.find((source) => source.id === activeSourceId) ?? sources[0],
    [sources, activeSourceId]
  )
  const input = activeSource?.text ?? ''
  const formatHint = activeSource?.formatHint ?? null
  const sourceResources = activeSource?.resources ?? EMPTY_PREPARED_RESOURCES
  const clipboardPayload = useMemo(
    () => activeSource ? clipboardPayloadForContentImportSource(activeSource) : null,
    [
      activeSource?.id,
      activeSource?.text,
      activeSource?.mimeType,
      activeSource?.codeEditor,
      activeSource?.codeEditorLanguage
    ]
  )

  const createSourceId = (): string => `source-${sourceSequenceRef.current++}`
  const candidateContext = useMemo(() => ({}), [activeSourceId, input, formatHint, clipboardPayload,
    sourceResources,
    insertionTarget, state, documentIntelligence, mathConversionMode, workspacePersistence, copy])
  const candidates = prepared?.context === candidateContext ? prepared.candidates : null

  useEffect(() => {
    setSelectedFormat(activeSource?.selectedFormat ?? 'plain')
    setDetectedFormat(null)
    setPrepared(null)
    setStatus({ kind: 'idle' })
    setPreviewPages([])
    setOcrProgress(null)
  }, [activeSourceId])

  useEffect(() => {
    const generation = ++candidateGenerationRef.current
    const timer = window.setTimeout(() => {
      void prepareCandidates({
        input,
        formatHint,
        clipboardPayload,
        target: insertionTarget,
        state,
        documentIntelligence,
        mathConversionMode,
        workspacePersistence,
        sourceResources,
        generation,
        generationRef: candidateGenerationRef,
        ownedImagesRef,
        setCandidates: (candidates) => setPrepared(candidates ? { context: candidateContext, candidates } : null),
        setSelectedFormat: (value) => {
          setSelectedFormat(value)
          setSources((current) => current.map((source) =>
            source.id === activeSourceId
              ? { ...source, selectedFormat: value }
              : source
          ))
        },
        setDetectedFormat,
        setStatus,
        copy
      })
    }, 120)
    return () => {
      window.clearTimeout(timer)
      if (candidateGenerationRef.current === generation) {
        candidateGenerationRef.current += 1
      }
    }
  }, [
    candidateContext,
    input,
    activeSourceId,
    formatHint,
    clipboardPayload,
    insertionTarget,
    state,
    documentIntelligence,
    mathConversionMode,
    workspacePersistence,
    copy
  ])

  useEffect(() => {
    if (!insertionTarget || !candidates) return
    const source = candidates[selectedFormat]
    if (source === null) {
      setStatus({ kind: 'error', message: copy.unavailable(FORMAT_LABELS[selectedFormat]) })
      return
    }
    const file = state.workspace.files[insertionTarget.filePath]
    if (!file) return
    const generation = ++previewGenerationRef.current
    const previewSource = previewOnBlankDocument
      ? source
      : insertionTarget.expectedSource.slice(0, insertionTarget.startOffset) +
        source +
        insertionTarget.expectedSource.slice(insertionTarget.endOffset)
    const providerWorkspace = createWorkspaceProviderInput(state.workspace)
    const previewWorkspace = {
      ...providerWorkspace,
      sourceRevision: insertionTarget.expectedRevision + 1,
      files: {
        ...providerWorkspace.files,
        [insertionTarget.filePath]: {
          path: insertionTarget.filePath,
          contents: previewSource
        }
      },
      resources: {
        ...providerWorkspace.resources,
        ...Object.fromEntries(ownedImagesRef.current.map(({ resource }) => [resource.path, resource]))
      }
    }
    setStatus({ kind: 'previewing', message: copy.compiling })
    void documentIntelligence.compileToSvgPages({ workspace: previewWorkspace })
      .then((pages) => {
        if (previewGenerationRef.current === generation) {
          setPreviewPages(pages)
          setReadyPreview({ candidates, format: selectedFormat, state, target: insertionTarget, blank: previewOnBlankDocument })
          setStatus({ kind: 'ready' })
        }
      })
      .catch((error) => {
        if (previewGenerationRef.current === generation) {
          setStatus({ kind: 'error', message: errorMessage(error) })
        }
      })
    return () => {
      if (previewGenerationRef.current === generation) {
        previewGenerationRef.current += 1
      }
    }
  }, [
    candidates,
    selectedFormat,
    insertionTarget,
    previewOnBlankDocument,
    state,
    documentIntelligence,
    copy
  ])

  const activeCandidateSource = candidates?.[selectedFormat] ?? null
  const canInsert = status.kind === 'ready' && activeCandidateSource !== null && !sourceLoading.pending && sourceLoading.error === null &&
    readyPreview?.candidates === candidates && readyPreview?.format === selectedFormat &&
    readyPreview?.state === state && readyPreview?.target === insertionTarget && readyPreview?.blank === previewOnBlankDocument

  const handleFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    await sourceLoading.read(async (signal) => {
      const loaded = await readContentImportSourceFile(file, locale, signal)
      if (!loaded.ingestion) return loaded
      const prepared = prepareSourceDocumentResources({
        ingestion: loaded.ingestion,
        rootPath: state.workspace.rootPath,
        target: insertionTarget
      })
      return { ...loaded, text: prepared.text, resources: prepared.resources }
    }, (loaded) => {
      const source = createFileContentImportSource({ id: createSourceId(), fileName: file.name,
        text: loaded.text, format: loaded.format, ingestion: loaded.ingestion,
        resources: loaded.resources })
      if (loaded.binarySource && loaded.ingestion?.receipt.sourceFormat === 'pdf' &&
        loaded.ingestion.receipt.requiresOcr) {
        binarySourcesRef.current.set(source.id, loaded.binarySource)
      }
      const replaceBlank = sources.length === 1 && sources[0].mimeType === null && sources[0].text === ''
      setSources(replaceBlank ? [source] : [...sources, source])
      setActiveSourceId(source.id)
    })
  }

  const handleOcr = async (): Promise<void> => {
    if (!activeSource?.ingestion?.receipt.requiresOcr || sourceLoading.pending) return
    const sourceId = activeSource.id
    const binarySource = binarySourcesRef.current.get(sourceId)
    if (!binarySource) return
    setOcrProgress(null)
    await sourceLoading.read((signal) => readContentImportSourceDocument({
      ...binarySource,
      signal,
      ocr: {
        mode: 'missing-pages',
        languages: ocrLanguages,
        runtimeAssets: createBundledPdfOcrRuntimeAssets(document.baseURI)
      },
      onProgress: (value) => setOcrProgress({ sourceId, value })
    }), (loaded) => {
      setSources((current) => current.map((source) => source.id === sourceId
        ? { ...source, text: loaded.text, ingestion: loaded.ingestion }
        : source))
      if (!loaded.ingestion?.receipt.requiresOcr) binarySourcesRef.current.delete(sourceId)
      setOcrProgress(null)
    })
  }

  const handleClipboard = async (provided?: EditorClipboardPayload): Promise<void> => {
    if (!provided && !readClipboard) return
    await sourceLoading.read(async () => readClipboard ? readClipboard(provided) : provided!, (payload) => {
      const next = createClipboardContentImportSources({
        payload,
        createId: createSourceId,
        emptyLabel: copy.untitledSource
      })
      assertContentImportSize(next.sources.reduce((bytes, source) => bytes + new TextEncoder().encode(source.text).byteLength, 0), locale)
      setSources(next.sources)
      setActiveSourceId(next.activeSourceId)
    })
  }

  const handleNewSource = (): void => {
    sourceLoading.invalidate()
    const source = createBlankContentImportSource({
      id: createSourceId(),
      label: copy.untitledSource
    })
    setSources([...sources, source])
    setActiveSourceId(source.id)
  }

  const handleCloseSource = (sourceId: string): void => {
    sourceLoading.invalidate()
    binarySourcesRef.current.delete(sourceId)
    const index = sources.findIndex((source) => source.id === sourceId)
    if (index < 0) return
    const remaining = sources.filter((source) => source.id !== sourceId)
    if (remaining.length === 0) {
      const source = createBlankContentImportSource({
        id: createSourceId(),
        label: copy.untitledSource
      })
      setSources([source])
      setActiveSourceId(source.id)
      return
    }
    setSources(remaining)
    if (activeSourceId === sourceId) {
      setActiveSourceId(remaining[Math.min(index, remaining.length - 1)].id)
    }
  }

  const handleFormat = (format: ContentImportSourceFormat | 'auto'): void => {
    sourceLoading.invalidate()
    const nextFormat = format === 'auto'
      ? detectedFormat ?? activeSource?.selectedFormat ?? 'plain'
      : format
    setSelectedFormat(nextFormat)
    setSources((current) => current.map((source) =>
      source.id === activeSourceId
        ? {
            ...source,
            formatHint: format === 'auto' ? null : format,
            selectedFormat: nextFormat
          }
        : source
    ))
  }

  return (
    <div className="contentImportBackdrop" role="presentation" onPointerDown={onClose}>
      <section
        ref={dialogRef}
        className="contentImportTool"
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="contentImportHeader">
          <div>
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
          <button type="button" className="contentImportIconButton" aria-label={copy.close} onClick={onClose}>
            <IconX size={17} stroke={1.7} />
          </button>
        </header>

        <div className="contentImportBody">
          <aside className="contentImportSources" aria-label={copy.sources}>
            <header>
              <span>{copy.sources}</span>
              <button
                type="button"
                aria-label={copy.newSource}
                title={copy.newSource}
                onClick={handleNewSource}
              >
                <IconPlus size={15} stroke={1.75} />
              </button>
            </header>
            <div className="contentImportSourceTabs">
              {sources.map((source) => (
                <div
                  className="contentImportSourceTab"
                  data-active={source.id === activeSourceId ? 'true' : undefined}
                  key={source.id}
                >
                  <button
                    type="button"
                    className="contentImportSourceTabButton"
                    onClick={() => { sourceLoading.invalidate(); setActiveSourceId(source.id) }}
                  >
                    <IconFileText size={15} stroke={1.6} />
                    <span>{source.label}</span>
                  </button>
                  <button
                    type="button"
                    className="contentImportSourceTabClose"
                    aria-label={copy.closeSource(source.label)}
                    title={copy.closeSource(source.label)}
                    onClick={() => handleCloseSource(source.id)}
                  >
                    <IconX size={13} stroke={1.7} />
                  </button>
                </div>
              ))}
            </div>
          </aside>

          <section className="contentImportSourcePane" aria-busy={sourceLoading.pending}>
            <div className="contentImportSourceToolbar">
              <label className="contentImportChooseFile">
                <IconFolderOpen size={15} stroke={1.7} />
                {copy.chooseFile}
                <input
                  type="file"
                  accept=".txt,.md,.markdown,.typ,.html,.htm,.mml,.mathml,.tex,.latex,.pdf,.docx,.pptx,.xlsx,text/plain,text/markdown,text/html,application/mathml+xml,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(event) => void handleFile(event)}
                />
              </label>
              {readClipboard ? (
                <button
                  type="button"
                  className="contentImportClipboardButton"
                  onClick={() => void handleClipboard()}
                >
                  <IconClipboardText size={15} stroke={1.7} />
                  {copy.pasteClipboard}
                </button>
              ) : null}
              <label className="contentImportFormatSelect">
                <ContentImportFormatIcon format={selectedFormat} size={15} stroke={1.7} />
                <span>{copy.format}</span>
                <select
                  aria-label={copy.format}
                  value={activeSource?.formatHint ?? 'auto'}
                  onChange={(event) => handleFormat(
                    event.currentTarget.value as ContentImportSourceFormat | 'auto'
                  )}
                >
                  <option value="auto">
                    {copy.autoFormat}{detectedFormat
                      ? ` · ${FORMAT_LABELS[detectedFormat]}`
                      : ''}
                  </option>
                  {CONTENT_IMPORT_SOURCE_FORMATS.map((format) => (
                    <option key={format} value={format}>
                      {FORMAT_LABELS[format]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {sourceLoading.error || activeSource?.ingestion ? (
              <div className="contentImportSourceNotices">
                {sourceLoading.error ? (
                  <div className="contentImportReadError" role="alert">{sourceLoading.error}</div>
                ) : null}
                {activeSource?.ingestion ? (
                  <SourceDocumentReport
                    ingestion={activeSource.ingestion}
                    locale={locale}
                    ocrControl={activeSource.ingestion.receipt.requiresOcr &&
                      binarySourcesRef.current.has(activeSource.id) ? {
                        languages: ocrLanguages,
                        pending: sourceLoading.pending,
                        ...(ocrProgress?.sourceId === activeSource.id
                          ? { progress: ocrProgress.value }
                          : {}),
                        onLanguagesChange: setOcrLanguages,
                        onRecognize: () => { void handleOcr() }
                      } : undefined}
                  />
                ) : null}
              </div>
            ) : null}
            <textarea
              data-dialog-autofocus
              aria-label={copy.sourceInput}
              value={input}
              spellCheck={false}
              placeholder={copy.sourcePlaceholder}
              onCompositionStart={() => sourceLoading.invalidate()}
              onPaste={(event) => {
                if (input.length > 0) return
                event.preventDefault()
                void handleClipboard(event.clipboardData ? createEditorClipboardPayload(event.clipboardData) : undefined)
              }}
              onChange={(event) => {
                sourceLoading.invalidate()
                const text = event.currentTarget.value
                binarySourcesRef.current.delete(activeSourceId)
                setSources((current) => current.map((source) =>
                  source.id === activeSourceId
                    ? { ...source, text, ingestion: undefined }
                    : source
                ))
              }}
            />
          </section>

          <aside
            className="contentImportResultPane editorToolResultPane"
            aria-label={copy.typstResult}
          >
            <EditorToolResultTabs
              value={resultView}
              onChange={setResultView}
              actions={(
                <>
                  <FormulaConversionSelect
                    value={mathConversionMode}
                    onChange={onMathConversionModeChange}
                  />
                  <BlankDocumentOption
                    checked={previewOnBlankDocument}
                    onChange={setPreviewOnBlankDocument}
                  />
                </>
              )}
            />
            {resultView === 'source' ? (
              <pre
                className="contentImportConvertedSource editorToolGeneratedSource"
                role="tabpanel"
              >
                {activeCandidateSource ?? ''}
              </pre>
            ) : (
              <div className="contentImportPreviewViewport">
                {previewPages.length > 0 ? (
                  <>
                    {status.kind === 'error' ? (
                      <div className="contentImportStatus contentImportStatus-error">
                        {status.message}
                      </div>
                    ) : null}
                    <EditorToolPreviewPages
                      className="contentImportPreviewPages"
                      label={copy.typstResult}
                      pages={previewPages}
                    />
                  </>
                ) : (
                  <div className={`contentImportStatus contentImportStatus-${status.kind}`}>
                    {status.kind === 'idle'
                      ? copy.empty
                      : status.kind === 'ready'
                        ? copy.empty
                        : status.message}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>

        <footer className="contentImportFooter">
          <span>{insertionTarget ? copy.insertAt(createWorkspacePathRelative({ rootPath: state.workspace.rootPath,
            path: insertionTarget.filePath }) ?? createWorkspacePathBasename(insertionTarget.filePath)) : copy.noTarget}</span>
          <div>
            <button type="button" className="contentImportSecondaryButton" onClick={onClose}>{copy.cancel}</button>
            <button
              type="button"
              className="contentImportPrimaryButton"
              disabled={!canInsert}
              onClick={() => {
                if (!canInsert || !activeCandidateSource) return
                if (!onInsert(activeCandidateSource, ownedImagesRef.current)) {
                  setStatus({ kind: 'error', message: copy.insertFailed })
                  return
                }
                ownedImagesRef.current = []
                onClose()
              }}
            >
              <IconFileImport size={16} stroke={1.8} />
              {copy.insert}
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}

async function prepareCandidates({
  input,
  formatHint,
  clipboardPayload,
  target,
  state,
  documentIntelligence,
  mathConversionMode,
  workspacePersistence,
  sourceResources,
  generation,
  generationRef,
  ownedImagesRef,
  setCandidates,
  setSelectedFormat,
  setDetectedFormat,
  setStatus,
  copy
}: {
  input: string
  formatHint: ContentImportSourceFormat | null
  clipboardPayload: EditorClipboardPayload | null
  target: ContentImportTarget | null
  state: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  mathConversionMode: MathConversionMode
  workspacePersistence?: WorkspacePersistenceApi
  sourceResources: readonly WorkspacePreparedResource[]
  generation: number
  generationRef: MutableRefObject<number>
  ownedImagesRef: MutableRefObject<WorkspacePreparedResource[]>
  setCandidates(value: ContentImportToolCandidates | null): void
  setSelectedFormat(value: ContentImportSourceFormat): void
  setDetectedFormat(value: ContentImportSourceFormat | null): void
  setStatus(value: ImportStatus): void
  copy: ContentImportCopy
}): Promise<void> {
  if (!input || !target) {
    setCandidates(null)
    setDetectedFormat(null)
    setStatus({ kind: 'idle' })
    return
  }
  setStatus({ kind: 'converting', message: copy.converting })
  ownedImagesRef.current = []
  if (generationRef.current !== generation) return

  const writtenImages: WorkspacePreparedResource[] = sourceResources.filter((prepared) =>
    input.includes(prepared.relativePath))
  try {
    const workspace = {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [target.filePath]: {
          path: target.filePath,
          contents: target.expectedSource
        }
      }
    }
    const plan = await documentIntelligence.prepareContentPaste({
      workspace,
      filePath: target.filePath,
      startOffset: target.startOffset,
      endOffset: target.endOffset,
      text: input,
      mathConversionMode
    })
    if (generationRef.current !== generation) return
    let richSource: string | null = null
    const richInterpretation = resolveRichSourceInterpretation({
      input,
      formatHint,
      clipboardPayload
    })
    const suppressAutomaticRichConversion = formatHint === null && clipboardPayload?.codeEditor
    const preparedHtml = richInterpretation && !suppressAutomaticRichConversion
      ? prepareHtmlToMarkdown(richInterpretation.html)
      : null
    if (preparedHtml?.fidelity === 'lossless') {
      const imagePaths: Array<string | null> = preparedHtml.images.map(() => null)
      if (
        preparedHtml.images.length > 0 &&
        workspacePersistence &&
        target.surface !== 'preamble'
      ) {
        const imported = await workspacePersistence.importRichPasteImages({
          rootPath: state.workspace.rootPath,
          sourceFilePath: target.filePath,
          images: preparedHtml.images.map((image, id) => ({ id, url: image.source }))
        })
        for (const image of imported.images) {
          if (image.status !== 'prepared' || image.id >= imagePaths.length) continue
          imagePaths[image.id] = image.relativePath
          writtenImages.push({ resource: image.resource, relativePath: image.relativePath })
        }
      }
      const markdown = finishHtmlToMarkdown(preparedHtml, imagePaths).markdown
      const htmlPlan = await documentIntelligence.prepareMarkdownPaste({
        workspace,
        filePath: target.filePath,
        startOffset: target.startOffset,
        endOffset: target.endOffset,
        markdown,
        mathConversionMode
      })
      richSource = htmlPlan.source
    }
    if (generationRef.current !== generation) {
      return
    }
    const nextCandidates: ContentImportToolCandidates = {
      ...createContentImportCandidates({ plan }),
      mathml: null
    }
    if (richInterpretation) nextCandidates[richInterpretation.format] = richSource

    const representationFormat = formatHint ?? formatForClipboardPayload(clipboardPayload)
    const coreFormatHint = representationFormat && isCoreContentInputFormat(representationFormat)
      ? representationFormat
      : undefined
    const detected = representationFormat ?? resolveDetectedContentFormat({
      plan,
      formatHint: coreFormatHint,
      codeEditorLanguage: clipboardPayload?.codeEditorLanguage,
      codeEditor: Boolean(clipboardPayload?.codeEditor),
      preferHtml: Boolean(preparedHtml?.hasRichSemantics)
    })
    setDetectedFormat(detected)
    const preferred = representationFormat ?? resolvePreferredContentFormat({
      plan,
      candidates: nextCandidates,
      formatHint: coreFormatHint,
      codeEditorLanguage: clipboardPayload?.codeEditorLanguage,
      codeEditor: Boolean(clipboardPayload?.codeEditor),
      preferHtml: Boolean(preparedHtml?.hasRichSemantics)
    })
    ownedImagesRef.current = writtenImages
    setCandidates(nextCandidates)
    setSelectedFormat(preferred)
  } catch (error) {
    if (generationRef.current === generation) {
      setCandidates(null)
      setDetectedFormat(null)
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }
}

type RichSourceFormat = Extract<ContentImportSourceFormat, 'html' | 'mathml'>

function resolveRichSourceInterpretation({
  input,
  formatHint,
  clipboardPayload
}: {
  input: string
  formatHint: ContentImportSourceFormat | null
  clipboardPayload: EditorClipboardPayload | null
}): { format: RichSourceFormat; html: string } | null {
  const explicitRichFormat = formatHint === 'html' || formatHint === 'mathml'
    ? formatHint
    : null
  if (formatHint !== null && !explicitRichFormat) return null

  const format = explicitRichFormat ?? richFormatForClipboardPayload(clipboardPayload)
  if (!format) return null
  const payload = explicitRichFormat
    ? richPayloadForSource(input, explicitRichFormat)
    : clipboardPayload
  if (!payload) return null
  const candidate = resolveRichClipboardHtml(payload)
  return candidate ? { format, html: candidate.html } : null
}

function richPayloadForSource(
  input: string,
  format: RichSourceFormat
): EditorClipboardPayload {
  return {
    plainText: '',
    html: format === 'html' ? input : '',
    ...(format === 'mathml' ? { officeMathml: input } : {})
  }
}

function richFormatForClipboardPayload(
  payload: EditorClipboardPayload | null
): RichSourceFormat | null {
  if (payload?.officeMathml !== undefined) return 'mathml'
  if (payload?.html) return 'html'
  return null
}

function formatForClipboardPayload(
  payload: EditorClipboardPayload | null
): ContentImportSourceFormat | null {
  if (payload?.typstSource !== undefined) return 'typst'
  if (payload?.markdownText !== undefined) return 'markdown'
  if (payload?.texSource !== undefined) return 'tex'
  return richFormatForClipboardPayload(payload)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
