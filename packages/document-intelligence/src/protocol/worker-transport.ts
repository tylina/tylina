import type { SidecarRequest, SidecarServeRequest } from './sidecar-request'
import type { TinymistTransport } from './tinymist-client'

type WorkerMessage = { data: unknown }
type WorkerFailure = { message?: string }

export interface WorkerEndpoint {
  postMessage(message: SidecarServeRequest): void
  addEventListener(type: 'message', listener: (event: WorkerMessage) => void): void
  addEventListener(type: 'error' | 'messageerror', listener: (event: WorkerFailure) => void): void
  removeEventListener(type: 'message', listener: (event: WorkerMessage) => void): void
  removeEventListener(type: 'error' | 'messageerror', listener: (event: WorkerFailure) => void): void
  terminate(): void
}

/** Ordered delivery, independent request correlation, and instance-owned Worker disposal. */
export function createWorkerTransport(worker: WorkerEndpoint): TinymistTransport {
  let nextId = 1
  let stopped: Error | undefined
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()

  function stop(error: Error): void {
    if (stopped) return
    stopped = error
    worker.removeEventListener('message', onMessage)
    worker.removeEventListener('error', onError)
    worker.removeEventListener('messageerror', onMessageError)
    worker.terminate()
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }

  function onMessage({ data }: WorkerMessage): void {
    if (!data || typeof data !== 'object' || !('id' in data) ||
      typeof data.id !== 'number' || !Number.isSafeInteger(data.id)) {
      stop(new Error('Compiler Worker returned an invalid response'))
      return
    }
    const request = pending.get(data.id)
    if (!request) return
    if (('result' in data) === ('error' in data) || ('error' in data && typeof data.error !== 'string')) {
      stop(new Error('Compiler Worker returned an invalid response'))
      return
    }
    pending.delete(data.id)
    if ('error' in data) request.reject(new Error(data.error as string))
    else if ('result' in data) request.resolve(data.result)
  }

  function onError(event: WorkerFailure): void {
    stop(new Error(event.message || 'Compiler Worker failed'))
  }

  function onMessageError(): void {
    stop(new Error('Compiler Worker response could not be deserialized'))
  }

  worker.addEventListener('message', onMessage)
  worker.addEventListener('error', onError)
  worker.addEventListener('messageerror', onMessageError)

  return {
    request(request: SidecarRequest): Promise<unknown> {
      if (stopped) return Promise.reject(stopped)
      const id = nextId++
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        try { worker.postMessage({ ...request, id }) }
        catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
      })
    },
    dispose() { stop(new Error('Compiler Worker was disposed')) }
  }
}
