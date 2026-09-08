/** Initialization can be shared; only its last waiting caller may stop the owning engine. */
export function createOwnedLspRequest(request: Promise<unknown>, cancel: () => void) {
  let settled = false
  let cancelled = false
  const consumers = new Set<symbol>()
  const completion = request.finally(() => { settled = true })
  return {
    get cancelled() { return cancelled },
    async wait(signal?: AbortSignal): Promise<unknown> {
      signal?.throwIfAborted()
      const consumer = Symbol()
      consumers.add(consumer)
      const abort = () => {
        consumers.delete(consumer)
        if (!settled && consumers.size === 0) { cancelled = true; cancel() }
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
