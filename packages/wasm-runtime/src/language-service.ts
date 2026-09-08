import { createRequestCancellationScope } from '@tylina/editor-host/request-cancellation'
import { createOwnedLspRequest } from '@tylina/editor-host/owned-lsp-request'
import { EngineOperationCancelled, isEngineProgress, type EngineOperationHandle, type ObserveEngineOperation } from '@tylina/document-intelligence/protocol'
import type {
  SourceEditorLanguageServiceApi, SourceEditorLanguageServiceServerNotification, SourceEditorLanguageServiceReset
} from '@tylina/editor-host/source-editor-language-service'
import type { LanguageServiceMessage, LanguageServiceResponse } from './language-service-protocol'

/** One lazily started language worker per host, shared by Source and Lens clients. */
export function createBrowserLanguageService(options: { observeOperation?: ObserveEngineOperation } = {}): SourceEditorLanguageServiceApi & { dispose(): void } {
  const requests = createRequestCancellationScope()
  let worker: Worker | undefined
  let nextId = 1
  let disposed = false
  let initializeKey: string | undefined
  let initializePromise: ReturnType<typeof createOwnedLspRequest> | undefined
  let initialized = false
  const resetHandlers = new Set<(event: SourceEditorLanguageServiceReset) => void>()
  let generation = 0
  const handlers = new Set<(notification: SourceEditorLanguageServiceServerNotification) => void>()
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timeout: ReturnType<typeof setTimeout>; finish: EngineOperationHandle }>()

  function stop(error: Error, event: SourceEditorLanguageServiceReset = {}) {
    generation++
    worker?.terminate()
    worker = undefined
    initializeKey = undefined
    initializePromise = undefined
    initialized = false
    for (const request of pending.values()) { clearTimeout(request.timeout); request.finish(); request.reject(error) }
    pending.clear()
    for (const handler of resetHandlers) handler(event)
  }

  function start() {
    if (worker) return worker
    const current = new Worker(new URL('./language-service-worker.ts', import.meta.url), { type: 'module', name: 'Tylina language service' })
    worker = current
    current.onmessage = ({ data }: MessageEvent<LanguageServiceResponse>) => {
      if (worker !== current) return
      if ('type' in data) {
        if (data.type === 'progress') {
          if (isEngineProgress(data.progress)) pending.get(data.id)?.finish.update?.(data.progress)
        } else for (const handler of handlers) handler(data.notification)
        return
      }
      const request = pending.get(data.id)
      if (!request) return
      clearTimeout(request.timeout)
      request.finish()
      pending.delete(data.id)
      if (data.error) request.reject(Object.assign(new Error(data.error.message), { code: data.error.code }))
      else request.resolve(data.result)
    }
    current.onerror = (event) => { if (worker === current) stop(new Error(event.message || 'Language service stopped unexpectedly')) }
    current.onmessageerror = () => { if (worker === current) stop(new Error('Could not read the language service response')) }
    return current
  }

  function send(type: LanguageServiceMessage['type'], method: string, params: unknown, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted()
    if (disposed) return Promise.reject(new Error('Language service is disposed'))
    const current = start()
    const id = nextId++
    const cancel = () => { if (worker === current && pending.has(id)) stop(new EngineOperationCancelled()) }
    const result = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => stop(new Error(`Language service timed out: ${method}`)), 180_000)
      pending.set(id, { resolve, reject, timeout, finish: () => {} })
      const finish = options.observeOperation?.({ kind: method,
        cancel
      })
      const entry = pending.get(id)
      if (entry) entry.finish = finish ?? (() => {})
      else { finish?.(); return }
      try { current.postMessage({ id, type, method, params } satisfies LanguageServiceMessage) }
      catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
    })
    return createOwnedLspRequest(result, cancel).wait(signal)
  }

  return {
    cancelRequest: requests.cancel,
    request({ method, params, requestId }) {
      return requests.run(requestId, (signal) => {
        if (method !== 'initialize') return send('request', method, params, signal)
        const input = params as { rootUri?: string; workspaceFolders?: unknown } | null
        const key = JSON.stringify([input?.rootUri ?? '', input?.workspaceFolders ?? []])
        if (initializePromise && initializeKey !== key) stop(new Error('Language workspace changed'), { initializingRootUri: input?.rootUri ?? '' })
        if (!initializePromise) {
          initializeKey = key
          const attemptGeneration = generation
          const attempt = send('request', method, params)
          initializePromise = createOwnedLspRequest(attempt.catch((error: unknown) => {
            if (initializeKey === key && generation === attemptGeneration) stop(error instanceof Error ? error : new Error(String(error)))
            throw error
          }), () => { if (generation === attemptGeneration) stop(new EngineOperationCancelled()) })
        }
        return initializePromise.wait(signal)
      })
    },
    async notify({ method, params }) {
      if (method === 'initialized') {
        if (initialized) return
        initialized = true
      }
      await send('notification', method, params)
    },
    onReset(handler) { resetHandlers.add(handler); return () => { resetHandlers.delete(handler) } },
    onNotification(handler) { handlers.add(handler); return () => { handlers.delete(handler) } },
    dispose() { disposed = true; requests.dispose(); stop(new Error('Language service is disposed')); handlers.clear(); resetHandlers.clear() }
  }
}
