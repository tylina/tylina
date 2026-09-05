export interface PreparedTemplatePackage {
  entrypoint: string
  files: { path: string; bytes: Uint8Array<ArrayBuffer> }[]
  manifest: { path: string; bytes: Uint8Array<ArrayBuffer> }
  documentation: { path: string; bytes: Uint8Array<ArrayBuffer> } | null
}

/** The temporary worker releases its compiler memory as soon as the archive is prepared. */
export function prepareTemplatePackage(
  template: { spec: string; namespace: string; name: string; version: string }, signal: AbortSignal
): Promise<PreparedTemplatePackage> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./template-package-worker.ts', import.meta.url), { type: 'module', name: 'Tylina template' })
    const finish = () => { worker.terminate(); clearTimeout(timeout); signal.removeEventListener('abort', abort) }
    const abort = () => { finish(); reject(signal.reason) }
    const timeout = setTimeout(() => { finish(); reject(new Error('Template download timed out. Try again.')) }, 180_000)
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    worker.onerror = (event) => { finish(); reject(new Error(event.message || 'Template extraction failed')) }
    worker.onmessageerror = () => { finish(); reject(new Error('Could not receive the template files')) }
    worker.postMessage(template)
  })
}
