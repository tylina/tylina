import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import type { EmbeddedRuntime, RuntimeRequest } from './types'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'

/** An owned connection; callers must create a fresh editor session after connection loss. */
export function createWebSocketRuntime(url: string | URL, onError?: (error: Error) => void): EmbeddedRuntime {
  const socket = new WebSocket(url)
  const notifications = new Set<(value: SourceEditorLanguageServiceServerNotification) => void>()
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void; cleanup(): void; signal?: AbortSignal }>()
  let nextId = 0
  let stopped: Error | undefined
  let resolveOpen: () => void
  let rejectOpen: (error: Error) => void
  const opened = new Promise<void>((resolve, reject) => { resolveOpen = resolve; rejectOpen = reject })
  // Opening may fail before the editor issues its first request.
  void opened.catch(() => undefined)
  const openTimer = setTimeout(() => stop(new Error('Tylina runtime connection timed out')), 15_000)
  function stop(error: Error, report = true) {
    if (stopped) return
    stopped = error
    clearTimeout(openTimer)
    rejectOpen(error)
    for (const request of pending.values()) { request.cleanup(); request.reject(error) }
    pending.clear(); notifications.clear()
    socket.close()
    if (report) onError?.(error)
  }
  socket.onopen = () => { clearTimeout(openTimer); resolveOpen() }
  socket.onclose = () => stop(new Error('Tylina runtime disconnected. Reload to reconnect; your edits remain available.'))
  socket.onerror = () => stop(new Error('Could not connect to the Tylina runtime'))
  socket.onmessage = ({ data }) => {
    try {
      if (typeof data !== 'string') throw new Error('Invalid runtime response')
      const message = JSON.parse(data)
      if (message.kind === 'notification' && typeof message.payload?.method === 'string') {
        notifications.forEach((handler) => handler(message.payload)); return
      }
      if (message.kind !== 'response' || !Number.isSafeInteger(message.id)) throw new Error('Invalid runtime response')
      const request = pending.get(message.id)
      if (!request) return
      request.cleanup(); pending.delete(message.id)
      if (request.signal?.aborted) request.reject(request.signal.reason)
      else if (message.cancelled === true) request.reject(new EngineOperationCancelled())
      else if (typeof message.error === 'string') request.reject(new Error(message.error))
      else request.resolve(message.result)
    } catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
  }
  return {
    async request(payload: RuntimeRequest, signal?: AbortSignal) {
      signal?.throwIfAborted()
      // No runtime operation exists before opening; abandoning this wait keeps other callers connected.
      await new Promise<void>((resolve, reject) => {
        const cancel = () => { cleanup(); reject(signal!.reason) }
        const cleanup = () => signal?.removeEventListener('abort', cancel)
        signal?.addEventListener('abort', cancel, { once: true })
        void opened.then(() => { cleanup(); resolve() }, (error: unknown) => { cleanup(); reject(error) })
      })
      signal?.throwIfAborted()
      if (stopped) throw stopped
      const id = ++nextId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          // A timed-out LSP request leaves its session state uncertain; close the connection.
          stop(new Error('Tylina runtime request timed out. Reload to reconnect.'))
        }, 180_000)
        const cancel = () => {
          if (!stopped) {
            try { socket.send(JSON.stringify({ kind: 'cancel', id })) }
            catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
          }
        }
        const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
        pending.set(id, { resolve, reject, cleanup, signal })
        try {
          socket.send(JSON.stringify({ kind: 'request', id, payload }))
          signal?.addEventListener('abort', cancel, { once: true })
        }
        catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
      })
    },
    onNotification(handler) {
      if (stopped) return () => undefined
      notifications.add(handler); return () => { notifications.delete(handler) }
    },
    dispose() { stop(new Error('Tylina runtime disposed'), false) }
  }
}
