export interface LatestOnlyAsyncQueueOptions<TRequest, TResult> {
  getKey(request: TRequest): string
  run(request: TRequest): Promise<TResult>
  onResolve(request: TRequest, result: TResult): void
  onReject(request: TRequest, error: unknown): void
}

export interface LatestOnlyAsyncQueue<TRequest> {
  enqueue(request: TRequest): void
  dispose(): void
  isRunning(): boolean
}

export function createLatestOnlyAsyncQueue<TRequest, TResult>({
  getKey,
  run,
  onResolve,
  onReject
}: LatestOnlyAsyncQueueOptions<TRequest, TResult>): LatestOnlyAsyncQueue<TRequest> {
  let activeRequest: TRequest | null = null
  let pendingRequest: TRequest | null = null
  let disposed = false

  const start = (request: TRequest): void => {
    activeRequest = request
    void run(request)
      .then((result) => {
        if (!disposed) {
          onResolve(request, result)
        }
      })
      .catch((error) => {
        if (!disposed) {
          onReject(request, error)
        }
      })
      .finally(() => {
        if (disposed) {
          activeRequest = null
          pendingRequest = null
          return
        }

        activeRequest = null
        const nextRequest = pendingRequest
        pendingRequest = null
        if (nextRequest) {
          start(nextRequest)
        }
      })
  }

  return {
    enqueue(request) {
      if (disposed) {
        return
      }

      if (!activeRequest) {
        start(request)
        return
      }

      if (getKey(activeRequest) === getKey(request)) {
        return
      }

      pendingRequest = request
    },
    dispose() {
      disposed = true
      activeRequest = null
      pendingRequest = null
    },
    isRunning() {
      return Boolean(activeRequest)
    }
  }
}
