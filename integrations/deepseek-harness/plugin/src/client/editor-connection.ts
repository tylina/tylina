import type { TylinaEditor } from '@tylina/embed'

/** Hiding the document retains this connection; only its owner may dispose or bind another session. */
export function connectHarnessEditor(options: {
  url: URL; sessionId: string; project?: string; editor: Pick<TylinaEditor, 'callTool'>; onDisconnect(error: Error): void
}) {
  const socket = new WebSocket(options.url)
  const pending = new Map<number, AbortController>()
  let closed = false
  let bound = false
  let resolveReady!: () => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  void ready.catch(() => undefined)
  const timer = setTimeout(() => stop(new Error('The Harness editor connection timed out')), 30_000)
  const send = (value: object) => { if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value)) }
  function stop(error: Error, report = true) {
    if (closed) return
    closed = true
    clearTimeout(timer)
    rejectReady(error)
    for (const controller of pending.values()) controller.abort(error)
    socket.close()
    if (report) options.onDisconnect(error)
  }
  socket.onopen = () => send({ kind: 'bind', sessionId: options.sessionId, project: options.project })
  socket.onclose = () => stop(new Error('The Harness editor connection closed. Reconnect before running document tools.'))
  socket.onerror = () => stop(new Error('Could not connect this editor to Harness'))
  socket.onmessage = ({ data }) => {
    try {
      if (closed) return
      if (typeof data !== 'string' || data.length > 4 * 1024 * 1024) throw new Error('Invalid Harness editor message')
      const message = JSON.parse(data)
      if (message.kind === 'error' && typeof message.message === 'string') { stop(new Error(message.message)); return }
      if (message.kind === 'bound' && message.sessionId === options.sessionId && !bound) {
        bound = true; clearTimeout(timer); resolveReady(); return
      }
      if (!bound || !Number.isSafeInteger(message.id) || message.id < 1) throw new Error('Invalid Harness editor call')
      if (message.kind === 'cancel') { pending.get(message.id)?.abort(new Error('The Harness tool was cancelled')); return }
      if (message.kind !== 'call' || typeof message.name !== 'string' || message.name.length > 128 || pending.has(message.id) || pending.size >= 16) {
        throw new Error('Invalid Harness editor call')
      }
      const controller = new AbortController()
      pending.set(message.id, controller)
      void options.editor.callTool(message.name, message.input, { signal: controller.signal }).then(
        (result) => send({ kind: 'result', id: message.id, result }),
        (error) => send({ kind: 'result', id: message.id, error: error instanceof Error ? error.message : String(error) })
      ).catch((error) => stop(error instanceof Error ? error : new Error(String(error))))
        .finally(() => pending.delete(message.id))
    } catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
  }
  return { ready, dispose() { stop(new Error('The Harness editor was closed'), false) } }
}
