import type { PdfOcrLanguage } from './pdf-ocr-contracts'

export { PDF_OCR_LANGUAGE_CODES } from './pdf-ocr-contracts'
export type { PdfOcrLanguage } from './pdf-ocr-contracts'

export interface PdfOcrRuntimeAssets {
  workerPath: string
  corePath: string
  langPath: string
  modelVersion: string
  nodeModulePath?: string
}

export interface PdfOcrOptions {
  mode: 'missing-pages'
  languages: readonly PdfOcrLanguage[]
  maxPages?: number
  rasterPpi?: number
  runtimeAssets?: PdfOcrRuntimeAssets
}

export interface PdfOcrReceipt {
  provider: string
  providerVersion: string
  modelVersion?: string
  languages: PdfOcrLanguage[]
  rasterPpi: number
  attemptedPages: number
  recognizedPages: number
  averageConfidence?: number
}

export interface PdfOcrProgress {
  phase: 'model' | 'page'
  progress: number
  page?: number
  completedPages: number
  totalPages: number
}

export type PdfOcrImage = OffscreenCanvas | Uint8Array<ArrayBuffer>

export interface PdfOcrProviderResult {
  text: string
  confidence?: number
}

export interface PdfOcrProviderContext {
  page: number
  signal?: AbortSignal
  onProgress?(progress: number): void
}

export interface PdfOcrProvider {
  provider: string
  providerVersion: string
  modelVersion?: string
  recognize(image: PdfOcrImage, context: PdfOcrProviderContext): Promise<PdfOcrProviderResult>
  terminate(): Promise<void>
}

export interface PdfOcrProviderFactoryOptions {
  languages: readonly PdfOcrLanguage[]
  runtimeAssets?: PdfOcrRuntimeAssets
  signal?: AbortSignal
  onModelProgress?(progress: number): void
}

export type PdfOcrProviderFactory = (
  options: PdfOcrProviderFactoryOptions
) => Promise<PdfOcrProvider>

const TESSERACT_VERSION = '7.0.0'
export const TESSERACT_MODEL_VERSION = '@tesseract.js-data/*@1.0.0/4.0.0_best_int'

export function createBundledPdfOcrRuntimeAssets(baseUrl: string | URL): PdfOcrRuntimeAssets {
  const root = new URL('ocr/tesseract/', baseUrl)
  return {
    workerPath: new URL('worker.min.js', root).href,
    corePath: new URL('core/', root).href,
    langPath: new URL('lang/', root).href,
    modelVersion: TESSERACT_MODEL_VERSION
  }
}

export const createTesseractOcrProvider: PdfOcrProviderFactory = async ({
  languages,
  runtimeAssets,
  signal,
  onModelProgress
}) => {
  throwIfAborted(signal)
  const nodeRuntime = isNodeRuntime()
  const tesseract = nodeRuntime && runtimeAssets?.nodeModulePath
    ? await import('./pdf-ocr-node-module').then(({ loadNodeTesseractModule }) =>
        loadNodeTesseractModule(runtimeAssets.nodeModulePath!))
    : await import('tesseract.js')
  throwIfAborted(signal)
  let progressTarget = onModelProgress
  let worker: Awaited<ReturnType<typeof tesseract.createWorker>> | null = null
  const workerPromise = tesseract.createWorker(
    [...languages],
    tesseract.OEM.LSTM_ONLY,
    {
      logger: ({ progress }) => progressTarget?.(clampProgress(progress)),
      ...(nodeRuntime ? { cacheMethod: 'none' } : {}),
      ...(runtimeAssets
        ? nodeRuntime
          ? {
              workerPath: runtimeAssets.workerPath,
              langPath: runtimeAssets.langPath
            }
          : {
              workerPath: runtimeAssets.workerPath,
              corePath: runtimeAssets.corePath,
              langPath: runtimeAssets.langPath,
              workerBlobURL: false
            }
        : {})
    }
  )
  const abort = () => {
    void workerPromise.then((created) => created.terminate()).catch(() => undefined)
  }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    worker = await workerPromise
    throwIfAborted(signal)
  } catch (error) {
    await worker?.terminate()
    throw error
  } finally {
    signal?.removeEventListener('abort', abort)
  }

  return {
    provider: 'tesseract.js',
    providerVersion: TESSERACT_VERSION,
    modelVersion: runtimeAssets?.modelVersion ?? 'tesseract.js default best_int model resolution',
    async recognize(image, context) {
      throwIfAborted(context.signal)
      progressTarget = context.onProgress
      const abortRecognition = () => { void worker?.terminate() }
      context.signal?.addEventListener('abort', abortRecognition, { once: true })
      try {
        const result = await worker!.recognize(
          image as Parameters<NonNullable<typeof worker>['recognize']>[0]
        )
        throwIfAborted(context.signal)
        return {
          text: result.data.text,
          confidence: Number.isFinite(result.data.confidence)
            ? result.data.confidence
            : undefined
        }
      } finally {
        context.signal?.removeEventListener('abort', abortRecognition)
        progressTarget = undefined
      }
    },
    async terminate() {
      const current = worker
      worker = null
      await current?.terminate()
    }
  }
}

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0
  return Math.max(0, Math.min(1, progress))
}

function isNodeRuntime(): boolean {
  return typeof process !== 'undefined' && Boolean(process.versions?.node) &&
    Reflect.get(process, 'type') !== 'renderer'
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
}
