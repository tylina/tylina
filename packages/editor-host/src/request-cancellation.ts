import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { unwrapEngineCancellation } from './engine-cancellation-ipc'

/** Signals stay in their realm; only request IDs cross contextBridge or another host boundary. */
export async function invokeCancellableHostRequest<T>(
  signal: AbortSignal | undefined,
  invoke: (requestId?: string) => Promise<T>,
  cancel: (requestId: string) => Promise<void>
): Promise<T> {
  signal?.throwIfAborted()
  if (!signal) return unwrapEngineCancellation(await invoke())
  const requestId = crypto.randomUUID()
  let cancellation: Promise<unknown> | undefined
  let cancellationError: unknown
  const abort = () => {
    try { cancellation = cancel(requestId).catch((error: unknown) => { cancellationError = error }) }
    catch (error) { cancellationError = error }
  }
  // Admission precedes cancellation on the same ordered carrier.
  const pending = invoke(requestId)
  signal.addEventListener('abort', abort, { once: true })
  if (signal.aborted) abort()
  try {
    const result = await pending
    signal.throwIfAborted()
    return unwrapEngineCancellation(result)
  } finally {
    signal.removeEventListener('abort', abort)
    await cancellation
    if (cancellationError) throw cancellationError
  }
}

/** One owner per browser host or Electron sender. Completed IDs never cancel later work. */
export function createRequestCancellationScope() {
  const pending = new Map<string, AbortController>()
  let disposed = false
  return {
    async run<T>(requestId: string | undefined, action: (signal?: AbortSignal) => Promise<T>): Promise<T> {
      if (disposed) throw new EngineOperationCancelled()
      if (requestId === undefined) return action()
      if (typeof requestId !== 'string' || !requestId || requestId.length > 128) throw new Error('Invalid engine request ID')
      if (pending.has(requestId)) throw new Error('Engine request ID is already active')
      if (pending.size >= 256) throw new Error('Too many cancellable engine requests')
      const controller = new AbortController()
      pending.set(requestId, controller)
      try {
        const result = await action(controller.signal)
        controller.signal.throwIfAborted()
        return result
      } finally { pending.delete(requestId) }
    },
    async cancel(requestId: string): Promise<void> {
      pending.get(requestId)?.abort(new EngineOperationCancelled())
    },
    dispose() {
      disposed = true
      for (const controller of pending.values()) controller.abort(new EngineOperationCancelled())
      pending.clear()
    }
  }
}
