import type { DocumentToolControlApi, TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'

/** Create signals in the renderer realm. Only cancellation ids cross an IPC context bridge. */
export function listenForDocumentToolRequests(api: DocumentToolControlApi,
  handle: (request: TylinaMcpRendererRequest, signal: AbortSignal) => Promise<TylinaMcpRendererResult>) {
  const pending = new Map<string, AbortController>()
  let disposed = false
  const unsubscribeCancel = api.onCancel?.((id) => pending.get(id)?.abort(new Error('Tylina document request cancelled')))
  const unsubscribe = api.onRequest(async (request, externalSignal) => {
    if (disposed) throw new Error('Tylina document control is disposed')
    if (pending.has(request.requestId)) throw new Error('Duplicate Tylina document request')
    if (pending.size >= 128) throw new Error('Too many pending Tylina document requests')
    const controller = new AbortController()
    const signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal
    pending.set(request.requestId, controller)
    try {
      signal.throwIfAborted()
      const result = await handle(request, signal)
      signal.throwIfAborted()
      return result
    } finally { pending.delete(request.requestId) }
  })
  return () => {
    disposed = true
    unsubscribe(); unsubscribeCancel?.()
    for (const controller of pending.values()) controller.abort(new Error('Tylina document control disposed'))
    pending.clear()
  }
}
