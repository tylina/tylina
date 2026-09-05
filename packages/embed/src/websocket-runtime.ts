import type { EmbeddedRuntime, RuntimeRequest } from './types'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'

/** An owned connection; callers must create a fresh editor session after connection loss. */
export function createWebSocketRuntime(url: string | URL, onError?: (error: Error) => void): EmbeddedRuntime {
  const socket = new WebSocket(url)
  const notifications = new Set<(value: SourceEditorLanguageServiceServerNotification) => void>()
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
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
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error) }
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
      clearTimeout(request.timer); pending.delete(message.id)
      if (typeof message.error === 'string') request.reject(new Error(message.error))
      else request.resolve(message.result)
    } catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
  }
  return {
    async request(payload: RuntimeRequest) {
      await opened
      if (stopped) throw stopped
      const id = ++nextId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          // A timed-out LSP request leaves its session state uncertain; close the connection.
          stop(new Error('Tylina runtime request timed out. Reload to reconnect.'))
        }, 180_000)
        pending.set(id, { resolve, reject, timer })
        try { socket.send(JSON.stringify({ kind: 'request', id, payload })) }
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
