import type {
  IngestSourceDocumentRequest,
  SourceIngestionResult
} from './index'
import type { PdfOcrProgress } from './pdf-ocr'

type IngestionWorkerResponse =
  | { kind: 'result'; result: SourceIngestionResult }
  | { kind: 'error'; message: string }
  | { kind: 'progress'; progress: PdfOcrProgress }

/** Parse binary source documents away from Document input and rendering. */
export async function ingestSourceDocumentOffMainThread(
  request: IngestSourceDocumentRequest
): Promise<SourceIngestionResult> {
  request.signal?.throwIfAborted()
  if (typeof Worker === 'undefined') {
    const ingestion = await import('./index')
    return ingestion.ingestSourceDocument(request)
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ingestion-worker.ts', import.meta.url), {
      type: 'module',
      name: 'Tylina source document ingestion'
    })
    let finished = false
    const finish = (error?: unknown, result?: SourceIngestionResult) => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      request.signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error) reject(error)
      else resolve(result!)
    }
    const abort = () => finish(
      request.signal?.reason ?? new DOMException('Source import cancelled', 'AbortError')
    )
    const timeout = setTimeout(() => {
      const duration = request.ocr ? 'ten minutes' : 'two minutes'
      finish(new Error(`Source document import did not finish within ${duration}`))
    }, request.ocr ? 600_000 : 120_000)
    request.signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      finish(new Error(event.message || 'The source import worker stopped'))
    }
    worker.onmessageerror = () => {
      finish(new Error('The source import worker returned an unreadable result'))
    }
    worker.onmessage = ({ data }: MessageEvent<IngestionWorkerResponse>) => {
      if (data.kind === 'progress') {
        request.onProgress?.(data.progress)
      } else if (data.kind === 'result') {
        finish(undefined, data.result)
      } else {
        finish(new Error(data.message))
      }
    }
    if (request.signal?.aborted) {
      abort()
      return
    }
    try {
      const bytes = request.bytes.slice()
      worker.postMessage({ name: request.name, bytes, ocr: request.ocr }, [bytes.buffer])
    } catch (error) {
      finish(error)
    }
  })
}
