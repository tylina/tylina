import type {
  SourceEditorLanguageServiceApi, SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import type { LanguageServiceMessage, LanguageServiceResponse } from './language-service-protocol'

/** One lazily started language worker per host, shared by Source and Lens clients. */
export function createBrowserLanguageService(): SourceEditorLanguageServiceApi & { dispose(): void } {
  let worker: Worker | undefined
  let nextId = 1
  let disposed = false
  let initializeKey: string | undefined
  let initializePromise: Promise<unknown> | undefined
  let initialized = false
  const handlers = new Set<(notification: SourceEditorLanguageServiceServerNotification) => void>()
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timeout: ReturnType<typeof setTimeout> }>()

  function stop(error: Error) {
    worker?.terminate()
    worker = undefined
    initializeKey = undefined
    initializePromise = undefined
    initialized = false
    for (const request of pending.values()) { clearTimeout(request.timeout); request.reject(error) }
    pending.clear()
  }

  function start() {
    if (worker) return worker
    const current = new Worker(new URL('./language-service-worker.ts', import.meta.url), { type: 'module', name: 'Tylina language service' })
    worker = current
    current.onmessage = ({ data }: MessageEvent<LanguageServiceResponse>) => {
      if (worker !== current) return
      if ('type' in data) {
        for (const handler of handlers) handler(data.notification)
        return
      }
      const request = pending.get(data.id)
      if (!request) return
      clearTimeout(request.timeout)
      pending.delete(data.id)
      if (data.error) request.reject(Object.assign(new Error(data.error.message), { code: data.error.code }))
      else request.resolve(data.result)
    }
    current.onerror = (event) => { if (worker === current) stop(new Error(event.message || 'Language service stopped unexpectedly')) }
    current.onmessageerror = () => { if (worker === current) stop(new Error('Could not read the language service response')) }
    return current
  }

  function send(type: LanguageServiceMessage['type'], method: string, params: unknown): Promise<unknown> {
    if (disposed) return Promise.reject(new Error('Language service is disposed'))
    const current = start()
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => stop(new Error(`Language service timed out: ${method}`)), 180_000)
      pending.set(id, { resolve, reject, timeout })
      try { current.postMessage({ id, type, method, params } satisfies LanguageServiceMessage) }
      catch (error) { clearTimeout(timeout); pending.delete(id); reject(error) }
    })
  }

  return {
    request({ method, params }) {
      if (method !== 'initialize') return send('request', method, params)
      const input = params as { rootUri?: string; workspaceFolders?: unknown } | null
      const key = JSON.stringify([input?.rootUri ?? '', input?.workspaceFolders ?? []])
      if (initializePromise && initializeKey !== key) stop(new Error('Language workspace changed'))
      if (!initializePromise) {
        initializeKey = key
        const attempt = send('request', method, params)
        initializePromise = attempt.catch((error: unknown) => {
          if (initializeKey === key) stop(error instanceof Error ? error : new Error(String(error)))
          throw error
        })
      }
      return initializePromise
    },
    async notify({ method, params }) {
      if (method === 'initialized') {
        if (initialized) return
        initialized = true
      }
      await send('notification', method, params)
    },
    onNotification(handler) { handlers.add(handler); return () => { handlers.delete(handler) } },
    dispose() { disposed = true; stop(new Error('Language service is disposed')); handlers.clear() }
  }
}
