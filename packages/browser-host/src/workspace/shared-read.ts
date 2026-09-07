/** Coalesce host I/O while at least one caller needs it; cancelled reads cannot own later callers. */
export function createSharedWorkspaceRead() {
  const pending = new Map<string, { controller: AbortController; consumers: Set<symbol>; promise: Promise<void> }>()
  return async (key: string, signal: AbortSignal, read: (signal: AbortSignal) => Promise<void>): Promise<void> => {
    signal.throwIfAborted()
    let entry = pending.get(key)
    if (!entry) {
      const controller = new AbortController()
      const promise = Promise.resolve().then(() => {
        controller.signal.throwIfAborted()
        return read(controller.signal)
      })
      entry = { controller, consumers: new Set(), promise }
      pending.set(key, entry)
      const owned = entry
      void promise.finally(() => { if (pending.get(key) === owned) pending.delete(key) }).catch(() => undefined)
    }
    const current = entry
    const consumer = Symbol()
    current.consumers.add(consumer)
    const cancel = () => {
      current.consumers.delete(consumer)
      if (current.consumers.size === 0) {
        if (pending.get(key) === current) pending.delete(key)
        current.controller.abort(signal.reason)
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    try { await current.promise }
    finally {
      signal.removeEventListener('abort', cancel)
      current.consumers.delete(consumer)
      signal.throwIfAborted()
    }
  }
}
