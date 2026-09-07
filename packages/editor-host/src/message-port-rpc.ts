import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

export interface RpcRequestOptions {
  timeoutMs?: number
  /** Cooperative cancellation: wait for the receiver to finish before settling. */
  signal?: AbortSignal
}

export interface RpcPeer {
  request<T = unknown>(method: string, params?: unknown, options?: RpcRequestOptions): Promise<T>
  emit(method: string, params?: unknown): void
  close(reason?: Error): void
}

/** Both ends own independent request IDs; a transferred port scopes the whole conversation. */
export function createRpcPeer(port: MessagePort, handlers: {
  request(method: string, params: unknown, signal: AbortSignal): unknown | Promise<unknown>
  event?(method: string, params: unknown): void
  close?(error: Error): void
}, timeoutMs = 180_000): RpcPeer {
  let sequence = 0
  let closed: Error | undefined
  const incoming = new Map<number, AbortController>()
  const pending = new Map<number, {
    resolve(value: unknown): void; reject(error: unknown): void; cleanup(): void; signal?: AbortSignal
  }>()
  const send = (message: unknown) => { if (closed) throw closed; port.postMessage(message) }
  const close = (error = new Error('Tylina connection was disposed')) => {
    if (closed) return
    try { port.postMessage({ kind: 'close', error: error.message }) } catch { /* Peer may already be gone. */ }
    closed = error
    port.close()
    for (const controller of incoming.values()) controller.abort(error)
    incoming.clear()
    for (const request of pending.values()) { request.cleanup(); request.reject(error) }
    pending.clear()
    handlers.close?.(error)
  }
  port.onmessageerror = () => close(new Error('Could not deserialize the Tylina connection'))
  port.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (closed) return
    if (!data || typeof data !== 'object' || !('kind' in data)) return close(new Error('Invalid Tylina message'))
    const message = data as { kind: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: string; cancelled?: boolean }
    if (message.kind === 'close') { close(new Error(message.error ?? 'Tylina connection closed')); return }
    if (message.kind === 'event' && typeof message.method === 'string') {
      handlers.event?.(message.method, message.params); return
    }
    if (!Number.isSafeInteger(message.id) || message.id! < 1) return close(new Error('Invalid Tylina request ID'))
    if (message.kind === 'cancel') { incoming.get(message.id!)?.abort(new EngineOperationCancelled()); return }
    if (message.kind === 'response') {
      const request = pending.get(message.id!)
      if (!request) return
      request.cleanup(); pending.delete(message.id!)
      if (request.signal?.aborted) request.reject(request.signal.reason)
      else if (message.cancelled === true) request.reject(new EngineOperationCancelled())
      else if (typeof message.error === 'string') request.reject(new Error(message.error))
      else request.resolve(message.result)
      return
    }
    if (message.kind !== 'request' || typeof message.method !== 'string' || incoming.has(message.id!)) {
      return close(new Error('Invalid Tylina request'))
    }
    const controller = new AbortController()
    incoming.set(message.id!, controller)
    void Promise.resolve().then(async () => {
      controller.signal.throwIfAborted()
      const result = await handlers.request(message.method!, message.params, controller.signal)
      controller.signal.throwIfAborted()
      return result
    }).then(
      (result) => { if (!closed) send({ kind: 'response', id: message.id, result }) },
      (error: unknown) => { if (!closed) send({ kind: 'response', id: message.id,
        error: error instanceof Error ? error.message : String(error),
        cancelled: controller.signal.aborted || (error instanceof Error && error.name === 'AbortError') }) }
    ).catch((error: unknown) => close(error instanceof Error ? error : new Error(String(error))))
      .finally(() => incoming.delete(message.id!))
  }
  port.start()
  return {
    request<T>(method: string, params?: unknown, options?: RpcRequestOptions): Promise<T> {
      if (closed) return Promise.reject(closed)
      const signal = options?.signal
      if (signal?.aborted) return Promise.reject(signal.reason)
      const id = ++sequence
      return new Promise<T>((resolve, reject) => {
        const cancel = () => { if (!closed) send({ kind: 'cancel', id }) }
        const budget = options?.timeoutMs ?? timeoutMs
        const timer = budget === 0 ? undefined : setTimeout(() => {
          cancel(); pending.get(id)?.cleanup(); pending.delete(id)
          reject(new Error(`Tylina request timed out: ${method}`))
        }, budget)
        const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
        pending.set(id, { resolve: (value) => resolve(value as T), reject, cleanup, signal })
        try {
          send({ kind: 'request', id, method, params })
          signal?.addEventListener('abort', cancel, { once: true })
        } catch (error) { cleanup(); pending.delete(id); reject(error) }
      })
    },
    emit(method, params) { send({ kind: 'event', method, params }) },
    close
  }
}
