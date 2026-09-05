export interface RpcPeer {
  request<T = unknown>(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<T>
  emit(method: string, params?: unknown): void
  close(reason?: Error): void
}

/** Both ends own independent request IDs; a transferred port scopes the whole conversation. */
export function createRpcPeer(port: MessagePort, handlers: {
  request(method: string, params: unknown): unknown | Promise<unknown>
  event?(method: string, params: unknown): void
  close?(error: Error): void
}, timeoutMs = 180_000): RpcPeer {
  let sequence = 0
  let closed: Error | undefined
  const pending = new Map<number, {
    resolve(value: unknown): void; reject(error: Error): void; timer?: ReturnType<typeof setTimeout>
  }>()
  const send = (message: unknown) => { if (closed) throw closed; port.postMessage(message) }
  const close = (error = new Error('Tylina connection was disposed')) => {
    if (closed) return
    try { port.postMessage({ kind: 'close', error: error.message }) } catch { /* Peer may already be gone. */ }
    closed = error
    port.close()
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error) }
    pending.clear()
    handlers.close?.(error)
  }
  port.onmessageerror = () => close(new Error('Could not deserialize the Tylina connection'))
  port.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (closed) return
    if (!data || typeof data !== 'object' || !('kind' in data)) return close(new Error('Invalid Tylina message'))
    const message = data as { kind: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: string }
    if (message.kind === 'close') { close(new Error(message.error ?? 'Tylina connection closed')); return }
    if (message.kind === 'event' && typeof message.method === 'string') {
      handlers.event?.(message.method, message.params); return
    }
    if (!Number.isSafeInteger(message.id) || message.id! < 1) return close(new Error('Invalid Tylina request ID'))
    if (message.kind === 'response') {
      const request = pending.get(message.id!)
      if (!request) return
      clearTimeout(request.timer); pending.delete(message.id!)
      if (typeof message.error === 'string') request.reject(new Error(message.error))
      else request.resolve(message.result)
      return
    }
    if (message.kind !== 'request' || typeof message.method !== 'string') return close(new Error('Invalid Tylina request'))
    void Promise.resolve().then(() => handlers.request(message.method!, message.params)).then(
      (result) => { if (!closed) send({ kind: 'response', id: message.id, result }) },
      (error: unknown) => { if (!closed) send({ kind: 'response', id: message.id, error: error instanceof Error ? error.message : String(error) }) }
    ).catch((error: unknown) => close(error instanceof Error ? error : new Error(String(error))))
  }
  port.start()
  return {
    request<T>(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<T> {
      if (closed) return Promise.reject(closed)
      const id = ++sequence
      return new Promise<T>((resolve, reject) => {
        const budget = options?.timeoutMs ?? timeoutMs
        const timer = budget === 0 ? undefined : setTimeout(() => {
          pending.delete(id)
          reject(new Error(`Tylina request timed out: ${method}`))
        }, budget)
        pending.set(id, { resolve: (value) => resolve(value as T), reject, timer })
        try { send({ kind: 'request', id, method, params }) }
        catch (error) { clearTimeout(timer); pending.delete(id); reject(error) }
      })
    },
    emit(method, params) { send({ kind: 'event', method, params }) },
    close
  }
}
