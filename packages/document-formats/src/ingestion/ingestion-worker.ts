/// <reference lib="webworker" />

import { ingestSourceDocument } from './index'

const worker = self as unknown as DedicatedWorkerGlobalScope

worker.onmessage = async ({
  data
}: MessageEvent<{ name: string; bytes: Uint8Array<ArrayBuffer> }>) => {
  try {
    const result = await ingestSourceDocument({ name: data.name, bytes: data.bytes })
    worker.postMessage({ kind: 'result', result })
  } catch (error) {
    worker.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : String(error)
    })
  }
}
