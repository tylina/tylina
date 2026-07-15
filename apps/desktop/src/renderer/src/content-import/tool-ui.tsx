import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type MutableRefObject
} from 'react'
import {
  IconClipboardText,
  IconCode,
  IconEye,
  IconFileImport,
  IconFileText,
  IconFileTypeTxt,
  IconFolderOpen,
  IconMath,
  IconPlus,
  IconX
} from '@tabler/icons-react'
import type { ContentInputFormat, MathConversionMode } from '@tylina/document-intelligence'
import type {
  RenderedSvgPage,
  TylinaApi
} from '../../../shared/document-intelligence'
import type {
  WorkspacePastedImageWriteResult,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'
import type { AppLocale } from '../../../shared/locale'
import type { EditorClipboardPayload } from '../../../shared/clipboard'
import type { EditorState } from '../editor/state'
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
  clipboardPayloadForContentImportSource,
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
  | { kind: 'ready'; pages: RenderedSvgPage[] }
  | { kind: 'error'; message: string }

type ImportResultView = 'source' | 'preview'

type ContentImportToolCandidates = ContentImportCandidates & Record<
  'rtf' | 'mathml',
  string | null
>

const FORMAT_LABELS: Record<ContentImportSourceFormat, string> = {
  plain: 'Plain Text',
  markdown: 'Markdown',
  typst: 'Typst',
  html: 'HTML',
  tex: 'TeX',
  rtf: 'RTF',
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
  if (format === 'rtf') return <IconFileTypeTxt size={size} stroke={stroke} />
  if (format === 'mathml') return <IconMath size={size} stroke={stroke} />
  return <ContentFormatIcon format={format} size={size} stroke={stroke} />
}

function isCoreContentInputFormat(
  format: ContentImportSourceFormat
): format is ContentInputFormat {
  return format !== 'rtf' && format !== 'mathml'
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
  preview: string
  convertedSource: string
  previewOnBlankDocument: string
  empty: string
  converting: string
  compiling: string
  unavailable: (format: string) => string
  insertAt: (path: string) => string
  noTarget: string
  cancel: string
  insert: string
}

const COPY: Record<AppLocale, ContentImportCopy> = {
  en: {
    title: 'Import Content',
    subtitle: 'Convert external text into source-backed Typst and preview it in this document.',
    close: 'Close',
    chooseFile: 'Choose file',
    pasteClipboard: 'Paste clipboard contents',
    sources: 'Sources',
    newSource: 'New source',
    closeSource: (name) => `Close ${name}`,
    untitledSource: 'Untitled',
    format: 'Format',
    autoFormat: 'Auto',
    sourcePlaceholder: 'Paste plain text, Markdown, Typst, HTML, RTF, MathML, or TeX…',
    preview: 'Preview',
    convertedSource: 'Converted Typst source',
    previewOnBlankDocument: 'Preview on blank document',
    empty: 'Choose a file or enter content to preview.',
    converting: 'Converting with the selected source parser…',
    compiling: 'Compiling Typst preview…',
    unavailable: (format) => `This source could not be interpreted as ${format}.`,
    insertAt: (path) => `Insert at ${path}`,
    noTarget: 'Choose a Document, Source, or Prefix caret or selection first.',
    cancel: 'Cancel',
    insert: 'Insert'
  },
  'zh-CN': {
    title: '导入内容',
    subtitle: '将外部内容转换为以源码为准的 Typst，并在当前文档中真实预览。',
    close: '关闭',
    chooseFile: '选择文件',
    pasteClipboard: '粘贴全部剪贴板内容',
    sources: '来源',
    newSource: '新建来源',
    closeSource: (name) => `关闭 ${name}`,
    untitledSource: '未命名',
    format: '格式',
    autoFormat: '自动识别',
    sourcePlaceholder: '粘贴纯文本、Markdown、Typst、HTML、RTF、MathML 或 TeX…',
    preview: '预览',
    convertedSource: '转换后的 Typst 源码',
    previewOnBlankDocument: '在空白文档中预览',
    empty: '选择文件或输入内容后即可预览。',
    converting: '正在使用所选源格式解析器转换…',
    compiling: '正在编译 Typst 预览…',
    unavailable: (format) => `无法将当前内容按 ${format} 解析。`,
    insertAt: (path) => `插入到 ${path}`,
    noTarget: '请先在 Document、Source 或 Prefix 中选择光标或选区。',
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
  mathConversionMode = 'mitex',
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
  readClipboard?: () => Promise<EditorClipboardPayload>
  onClose(): void
  onInsert(source: string, resources: readonly WorkspacePastedImageWriteResult[]): boolean
}): JSX.Element {
  const copy = COPY[locale]
  const insertionTarget = useMemo(
    () => target === undefined ? createDocumentContentImportTarget(state) : target,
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
  const [candidates, setCandidates] = useState<ContentImportToolCandidates | null>(null)
  const [status, setStatus] = useState<ImportStatus>({ kind: 'idle' })
  const [resultView, setResultView] = useState<ImportResultView>('preview')
  const [previewOnBlankDocument, setPreviewOnBlankDocument] = useState(false)
  const candidateGenerationRef = useRef(0)
  const previewGenerationRef = useRef(0)
  const ownedImagesRef = useRef<WorkspacePastedImageWriteResult[]>([])
  const committedRef = useRef(false)
  const activeSource = useMemo(
    () => sources.find((source) => source.id === activeSourceId) ?? sources[0],
    [sources, activeSourceId]
  )
  const input = activeSource?.text ?? ''
  const formatHint = activeSource?.formatHint ?? null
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

  useEffect(() => {
    return () => {
      if (!committedRef.current) {
        void discardOwnedImages(workspacePersistence, state.workspace.rootPath, ownedImagesRef.current)
      }
    }
  }, [state.workspace.rootPath, workspacePersistence])

  useEffect(() => {
    setSelectedFormat(activeSource?.selectedFormat ?? 'plain')
    setDetectedFormat(null)
    setCandidates(null)
    setStatus({ kind: 'idle' })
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
        generation,
        generationRef: candidateGenerationRef,
        ownedImagesRef,
        setCandidates,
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
    const previewWorkspace = {
      ...state.workspace,
      sourceRevision: insertionTarget.expectedRevision + 1,
      files: {
        ...state.workspace.files,
        [insertionTarget.filePath]: {
          path: insertionTarget.filePath,
          contents: previewSource
        }
      },
      resources: {
        ...state.workspace.resources,
        ...Object.fromEntries(ownedImagesRef.current.map(({ resource }) => [resource.path, resource]))
      }
    }
    setStatus({ kind: 'previewing', message: copy.compiling })
    void documentIntelligence.compileToSvgPages({ workspace: previewWorkspace })
      .then((pages) => {
        if (previewGenerationRef.current === generation) {
          setStatus({ kind: 'ready', pages })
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
  const canInsert = status.kind === 'ready' && activeCandidateSource !== null

  const handleFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    const source = createFileContentImportSource({
      id: createSourceId(),
      fileName: file.name,
      text: await file.text(),
      format: formatForFileName(file.name)
    })
    const replaceBlank = sources.length === 1 &&
      sources[0].mimeType === null &&
      sources[0].text === ''
    setSources(replaceBlank ? [source] : [...sources, source])
    setActiveSourceId(source.id)
  }

  const handleClipboard = async (): Promise<void> => {
    if (!readClipboard) return
    try {
      const payload = await readClipboard()
      const next = createClipboardContentImportSources({
        payload,
        createId: createSourceId,
        emptyLabel: copy.untitledSource
      })
      setSources(next.sources)
      setActiveSourceId(next.activeSourceId)
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }

  const handleNewSource = (): void => {
    const source = createBlankContentImportSource({
      id: createSourceId(),
      label: copy.untitledSource
    })
    setSources([...sources, source])
    setActiveSourceId(source.id)
  }

  const handleCloseSource = (sourceId: string): void => {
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
        className="contentImportTool"
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose()
        }}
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
                    onClick={() => setActiveSourceId(source.id)}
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

          <section className="contentImportSourcePane">
            <div className="contentImportSourceToolbar">
              <label className="contentImportChooseFile">
                <IconFolderOpen size={15} stroke={1.7} />
                {copy.chooseFile}
                <input
                  type="file"
                  accept=".txt,.md,.markdown,.typ,.html,.htm,.rtf,.mml,.mathml,.tex,.latex,text/plain,text/markdown,text/html,text/rtf,application/mathml+xml"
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
            <textarea
              aria-label="Content to import"
              value={input}
              spellCheck={false}
              placeholder={copy.sourcePlaceholder}
              onPaste={(event) => {
                if (input.length > 0 || !readClipboard) return
                event.preventDefault()
                void handleClipboard()
              }}
              onChange={(event) => {
                const text = event.currentTarget.value
                setSources((current) => current.map((source) =>
                  source.id === activeSourceId ? { ...source, text } : source
                ))
              }}
            />
          </section>

          <aside className="contentImportResultPane" aria-label="Typst import result">
            <div className="contentImportResultTabs">
              <div role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultView === 'preview'}
                  data-active={resultView === 'preview' ? 'true' : undefined}
                  onClick={() => setResultView('preview')}
                >
                  <IconEye size={14} stroke={1.7} />
                  {copy.preview}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultView === 'source'}
                  data-active={resultView === 'source' ? 'true' : undefined}
                  onClick={() => setResultView('source')}
                >
                  <IconCode size={14} stroke={1.7} />
                  {copy.convertedSource}
                </button>
              </div>
              <label className="contentImportBlankPreviewOption">
                <input
                  type="checkbox"
                  checked={previewOnBlankDocument}
                  onChange={(event) => setPreviewOnBlankDocument(event.currentTarget.checked)}
                />
                <span>{copy.previewOnBlankDocument}</span>
              </label>
            </div>
            {resultView === 'source' ? (
              <pre className="contentImportConvertedSource" role="tabpanel">
                {activeCandidateSource ?? ''}
              </pre>
            ) : (
              <div className="contentImportPreviewViewport" role="tabpanel">
                {status.kind === 'ready' ? (
                  status.pages.map((page) => (
                    <div
                      className="contentImportPreviewPage"
                      key={page.pageIndex}
                      style={{ aspectRatio: `${page.pageSize.width} / ${page.pageSize.height}` }}
                      dangerouslySetInnerHTML={{ __html: page.svg }}
                    />
                  ))
                ) : (
                  <div className={`contentImportStatus contentImportStatus-${status.kind}`}>
                    {status.kind === 'idle'
                      ? copy.empty
                      : status.message}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>

        <footer className="contentImportFooter">
          <span>{insertionTarget ? copy.insertAt(insertionTarget.filePath) : copy.noTarget}</span>
          <div>
            <button type="button" className="contentImportSecondaryButton" onClick={onClose}>{copy.cancel}</button>
            <button
              type="button"
              className="contentImportPrimaryButton"
              disabled={!canInsert}
              onClick={() => {
                if (!activeCandidateSource || !onInsert(activeCandidateSource, ownedImagesRef.current)) return
                committedRef.current = true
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
  generation: number
  generationRef: MutableRefObject<number>
  ownedImagesRef: MutableRefObject<WorkspacePastedImageWriteResult[]>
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
  await discardOwnedImages(workspacePersistence, state.workspace.rootPath, ownedImagesRef.current)
  ownedImagesRef.current = []
  if (generationRef.current !== generation) return

  const writtenImages: WorkspacePastedImageWriteResult[] = []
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
      if (preparedHtml.images.length > 0 && workspacePersistence) {
        const imported = await workspacePersistence.importRichPasteImages({
          rootPath: state.workspace.rootPath,
          sourceFilePath: target.filePath,
          images: preparedHtml.images.map((image, id) => ({ id, url: image.source }))
        })
        for (const image of imported.images) {
          if (image.status !== 'written' || image.id >= imagePaths.length) continue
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
      await discardOwnedImages(workspacePersistence, state.workspace.rootPath, writtenImages)
      return
    }
    const nextCandidates: ContentImportToolCandidates = {
      ...createContentImportCandidates({ plan }),
      rtf: null,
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
    await discardOwnedImages(workspacePersistence, state.workspace.rootPath, writtenImages)
    if (generationRef.current === generation) {
      setCandidates(null)
      setDetectedFormat(null)
      setStatus({ kind: 'error', message: errorMessage(error) })
    }
  }
}

type RichSourceFormat = Extract<ContentImportSourceFormat, 'html' | 'rtf' | 'mathml'>

function resolveRichSourceInterpretation({
  input,
  formatHint,
  clipboardPayload
}: {
  input: string
  formatHint: ContentImportSourceFormat | null
  clipboardPayload: EditorClipboardPayload | null
}): { format: RichSourceFormat; html: string } | null {
  const explicitRichFormat = formatHint === 'html' || formatHint === 'rtf' || formatHint === 'mathml'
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
    ...(format === 'rtf' ? { rtf: input } : {}),
    ...(format === 'mathml' ? { officeMathml: input } : {})
  }
}

function richFormatForClipboardPayload(
  payload: EditorClipboardPayload | null
): RichSourceFormat | null {
  if (payload?.officeMathml !== undefined) return 'mathml'
  if (payload?.rtf !== undefined) return 'rtf'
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

function createDocumentContentImportTarget(state: EditorState): ContentImportTarget | null {
  const range = state.selectedSourceRange
  if (!range) return null
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) return null
  return {
    surface: 'document',
    filePath: range.filePath,
    startOffset: range.start.offset,
    endOffset: range.end.offset,
    expectedSource: source,
    expectedRevision: state.workspace.sourceRevision
  }
}

function formatForFileName(fileName: string): ContentImportSourceFormat {
  const dot = fileName.lastIndexOf('.')
  const extension = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''
  if (extension === 'typ') return 'typst'
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'rtf') return 'rtf'
  if (extension === 'mml' || extension === 'mathml') return 'mathml'
  if (extension === 'tex' || extension === 'latex') return 'tex'
  return 'plain'
}

async function discardOwnedImages(
  workspacePersistence: WorkspacePersistenceApi | undefined,
  rootPath: string,
  images: readonly WorkspacePastedImageWriteResult[]
): Promise<void> {
  if (!workspacePersistence || images.length === 0) return
  await Promise.all(images.map(({ resource }) =>
    Promise.resolve(workspacePersistence.discardPastedWorkspaceImage({
      rootPath,
      resourcePath: resource.path,
      contentsBase64: resource.contentsBase64 ?? ''
    })).catch(() => undefined)
  ))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
