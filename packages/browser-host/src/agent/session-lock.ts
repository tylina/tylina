/** Browser-owned locks survive timer throttling and release automatically when a tab closes. */
export async function withAgentSessionLock<T>(name: string, id: string, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  if (!navigator.locks) throw new Error('This browser cannot safely coordinate Agent conversations. Use a browser with Web Locks support.')
  return navigator.locks.request(`tylina-agent:${JSON.stringify([name, id])}`, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('This conversation is busy in another tab. Stop its response or close that tab before continuing.')
    signal?.throwIfAborted()
    // Cancellation must settle document writes and their receipts before releasing ownership.
    return operation()
  })
}
