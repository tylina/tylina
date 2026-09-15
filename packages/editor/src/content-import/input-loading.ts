import { useEffect, useRef, useState } from 'react'
import type { AppLocale } from '@tylina/editor-host/locale'
import type { WorkspacePreparedResource } from '@tylina/editor-host/workspace-persistence'
import type {
  PdfOcrOptions,
  PdfOcrProgress,
  SourceIngestionResult
} from '@tylina/document-formats/ingestion'
import { detectSourceDocumentFormat } from '@tylina/document-formats/ingestion'
import type { ContentImportSourceFormat } from './source-model'

export const CONTENT_IMPORT_MAX_BYTES = 32 * 1024 * 1024

export function useContentImportLoading(scope: string) {
  const generation = useRef(0)
  const active = useRef<AbortController | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  useEffect(() => () => {
    generation.current++
    active.current?.abort()
  }, [scope])
  return {
    error,
    pending,
    invalidate() {
      generation.current++
      active.current?.abort()
      active.current = null
      setError(null)
      setPending(false)
    },
    async read<T>(load: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void) {
      active.current?.abort()
      const controller = new AbortController()
      active.current = controller
      const request = ++generation.current
      setError(null)
      setPending(true)
      try {
        const value = await load(controller.signal)
        if (generation.current === request) apply(value)
      } catch (error) {
        if (generation.current === request && !controller.signal.aborted) {
          setError(error instanceof Error ? error.message : String(error))
        }
      } finally {
        if (generation.current === request) {
          active.current = null
          setPending(false)
        }
      }
    }
  }
}

export interface LoadedContentImportFile {
  text: string
  format: ContentImportSourceFormat
  ingestion?: SourceIngestionResult
  resources?: WorkspacePreparedResource[]
  binarySource?: { name: string; bytes: Uint8Array<ArrayBuffer> }
}

export async function readContentImportSourceFile(
  file: File,
  locale: AppLocale,
  signal?: AbortSignal
): Promise<LoadedContentImportFile> {
  assertContentImportSize(file.size, locale)
  const bytes = new Uint8Array(await file.arrayBuffer())
  assertContentImportSize(bytes.byteLength, locale)
  signal?.throwIfAborted()
  if (detectSourceDocumentFormat(file.name)) {
    const loaded = await readContentImportSourceDocument({ name: file.name, bytes, signal })
    return { ...loaded, binarySource: { name: file.name, bytes } }
  }
  return {
    text: decodeContentImportText(bytes, locale),
    format: formatForTextFileName(file.name)
  }
}

export async function readContentImportSourceDocument({
  name,
  bytes,
  signal,
  ocr,
  onProgress
}: {
  name: string
  bytes: Uint8Array<ArrayBuffer>
  signal?: AbortSignal
  ocr?: PdfOcrOptions
  onProgress?(progress: PdfOcrProgress): void
}): Promise<LoadedContentImportFile> {
  const { ingestSourceDocumentOffMainThread } = await import(
    '@tylina/document-formats/ingestion-worker'
  )
  const ingestion = await ingestSourceDocumentOffMainThread({
    name,
    bytes,
    signal,
    ocr,
    onProgress
  })
  return { text: ingestion.markdown, format: 'markdown', ingestion }
}

export function assertContentImportSize(bytes: number, locale: AppLocale): void {
  if (bytes > CONTENT_IMPORT_MAX_BYTES) throw new Error(locale === 'zh-CN'
    ? '导入内容超过 32 MB。请选择较小的文件或分批粘贴。'
    : 'The import exceeds 32 MB. Choose a smaller file or paste in smaller parts.')
}

export async function readContentImportFile(file: File, locale: AppLocale): Promise<string> {
  assertContentImportSize(file.size, locale)
  const bytes = await file.arrayBuffer()
  assertContentImportSize(bytes.byteLength, locale)
  return decodeContentImportText(new Uint8Array(bytes), locale)
}

function decodeContentImportText(bytes: Uint8Array, locale: AppLocale): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error(locale === 'zh-CN'
    ? '此文件不是 UTF-8 文本。请选择文本、Markdown、Typst、HTML、MathML 或 TeX 文件。'
    : 'This file is not UTF-8 text. Choose a text, Markdown, Typst, HTML, MathML or TeX file.') }
}

function formatForTextFileName(fileName: string): ContentImportSourceFormat {
  const pathname = new URL(fileName, 'https://source.invalid/').pathname
  const extension = pathname.slice(pathname.lastIndexOf('.') + 1).toLocaleLowerCase()
  if (extension === 'typ') return 'typst'
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'mml' || extension === 'mathml') return 'mathml'
  if (extension === 'tex' || extension === 'latex') return 'tex'
  return 'plain'
}
