/** Initialization can be shared; only its last waiting caller may stop the owning process. */
export function createOwnedLspRequest(request: Promise<unknown>, cancel: () => void) {
  let settled = false
  const consumers = new Set<symbol>()
  const completion = request.finally(() => { settled = true })
  return {
    async wait(signal?: AbortSignal): Promise<unknown> {
      signal?.throwIfAborted()
      const consumer = Symbol()
      consumers.add(consumer)
      const abort = () => {
        consumers.delete(consumer)
        if (!settled && consumers.size === 0) cancel()
      }
      if (!settled) signal?.addEventListener('abort', abort, { once: true })
      try { return await completion }
      finally {
        signal?.removeEventListener('abort', abort)
        consumers.delete(consumer)
        signal?.throwIfAborted()
      }
    }
  }
}
