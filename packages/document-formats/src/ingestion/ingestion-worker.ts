/// <reference lib="webworker" />

import { ingestSourceDocument } from './index'
import type { PdfOcrOptions } from './pdf-ocr'

const worker = self as unknown as DedicatedWorkerGlobalScope

worker.onmessage = async ({
  data
}: MessageEvent<{
  name: string
  bytes: Uint8Array<ArrayBuffer>
  ocr?: PdfOcrOptions
}>) => {
  try {
    const result = await ingestSourceDocument({
      name: data.name,
      bytes: data.bytes,
      ocr: data.ocr,
      onProgress: (progress) => worker.postMessage({ kind: 'progress', progress })
    })
    worker.postMessage(
      { kind: 'result', result },
      result.resources.map((resource) => resource.bytes.buffer)
    )
  } catch (error) {
    worker.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : String(error)
    })
  }
}
