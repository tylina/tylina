interface LifecycleEventSource {
  once(event: string, listener: () => void): unknown
}

export interface StdioServerLifecycleOptions {
  signals: LifecycleEventSource
  input: LifecycleEventSource
  close(): Promise<void>
  dispose(): void
  exit(code: number): void
  onError?(error: unknown): void
}

export function installStdioServerLifecycle({
  signals,
  input,
  close,
  dispose,
  exit,
  onError
}: StdioServerLifecycleOptions): () => Promise<void> {
  let isClosing = false
  let shutdownPromise: Promise<void> | null = null
  const reportError = (error: unknown): void => {
    try {
      onError?.(error)
    } catch {
      // Shutdown must continue even if reporting fails.
    }
  }
  const shutdown = (): Promise<void> => {
    if (isClosing) return shutdownPromise ?? Promise.resolve()
    isClosing = true
    try {
      dispose()
    } catch (error) {
      reportError(error)
    }
    let closePromise: Promise<void>
    try {
      closePromise = close()
    } catch (error) {
      reportError(error)
      closePromise = Promise.resolve()
    }
    shutdownPromise = closePromise
      .catch(reportError)
      .then(() => exit(0))
    return shutdownPromise
  }
  const requestShutdown = (): void => {
    void shutdown()
  }
  signals.once('SIGINT', requestShutdown)
  signals.once('SIGTERM', requestShutdown)
  input.once('end', requestShutdown)
  input.once('close', requestShutdown)
  return shutdown
}
