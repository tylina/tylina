/// <reference lib="webworker" />
import { mergeGitTrees } from '@tylina/repository/merge'
import type { GitFile } from '@tylina/repository'
const worker = self as unknown as DedicatedWorkerGlobalScope
const reads = new Map<string, { resolve(bytes: Uint8Array<ArrayBuffer>): void; reject(error: Error): void }>()
const cache = new Map<string, Promise<Uint8Array<ArrayBuffer>>>()
const readBlob = (oid: string) => {
  let pending = cache.get(oid)
  if (!pending) {
    pending = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => { reads.set(oid, { resolve, reject }); worker.postMessage({ type: 'read', oid }) })
    cache.set(oid, pending)
  }
  return pending
}
worker.onmessage = ({ data }) => {
  if (data.type === 'blob') {
    const pending = reads.get(data.oid)
    reads.delete(data.oid)
    if (data.error) pending?.reject(new Error(data.error))
    else pending?.resolve(data.bytes)
    return
  }
  if (data.type === 'merge') {
    const input = data.input as { base: GitFile[]; local: GitFile[]; remote: GitFile[] }
    void mergeGitTrees(input, readBlob, new AbortController().signal).then((result) => {
      worker.postMessage({ type: 'result', result }, result.objects.map((object) => object.bytes.buffer))
    }).catch((error: unknown) => worker.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }))
  }
}
