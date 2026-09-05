import type { GitFile } from '@tylina/repository'
import type { GitTreeMerge } from '@tylina/repository/merge'

/** A merge can be CPU intensive. Its own worker keeps Document input and cancellation responsive. */
export function mergeInWorker(input: { base: GitFile[]; local: GitFile[]; remote: GitFile[] },
  readBlob: (oid: string) => Promise<Uint8Array<ArrayBuffer>>, signal: AbortSignal): Promise<GitTreeMerge> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./merge-worker.ts', import.meta.url), { type: 'module', name: 'tylina-git-merge' })
  return new Promise((resolve, reject) => {
    let finished = false
    const finish = (error?: unknown, result?: GitTreeMerge) => {
      if (finished) return
      finished = true; clearTimeout(timer); signal.removeEventListener('abort', abort); worker.terminate()
      if (error) reject(error); else resolve(result!)
    }
    const abort = () => finish(signal.reason ?? new DOMException('Git merge cancelled', 'AbortError'))
    const timer = setTimeout(() => finish(new Error('The Git merge did not finish. Your working files have not changed.')), 120_000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => { event.preventDefault(); finish(new Error('The Git merge worker stopped. Your working files have not changed.')) }
    worker.onmessageerror = () => finish(new Error('The Git merge worker returned an unreadable result'))
    worker.onmessage = ({ data }) => {
      if (data.type === 'result') finish(undefined, data.result)
      else if (data.type === 'error') finish(new Error(data.message))
      else if (data.type === 'read') {
        void readBlob(data.oid).then((value) => {
          if (finished) return
          const bytes = value.slice()
          worker.postMessage({ type: 'blob', oid: data.oid, bytes }, [bytes.buffer])
        }).catch((error: unknown) => {
          if (!finished) worker.postMessage({ type: 'blob', oid: data.oid, error: error instanceof Error ? error.message : String(error) })
        })
      }
    }
    worker.postMessage({ type: 'merge', input })
  })
}
