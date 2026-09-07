import { EngineOperationCancelled, isEngineProgress, type EngineOperationHandle, type ObserveEngineOperation } from './engine-operation'
import type { SidecarRequest, SidecarServeRequest } from './sidecar-request'
import type { TinymistTransport } from './tinymist-client'
import type { WorkspaceFileResolver } from './workspace-file-transport'

type WorkerMessage = { data: unknown }
type WorkerFailure = { message?: string }

export class CompilerWorkerError extends Error {
  override name = 'CompilerWorkerError'
}

export interface WorkerTransportOptions {
  timeoutMs?: number
  startupTimeoutMs?: number
  resolveFiles?: WorkspaceFileResolver
  observeOperation?: ObserveEngineOperation
  onCancel?(): void
  onFailure?(error: CompilerWorkerError): void
}

export interface WorkerEndpoint {
  postMessage(message: SidecarServeRequest | { id: number; type: 'workspace-files'; files?: Array<{ path: string; contentsBase64: string }>; error?: string }): void
  addEventListener(type: 'message', listener: (event: WorkerMessage) => void): void
  addEventListener(type: 'error' | 'messageerror', listener: (event: WorkerFailure) => void): void
  removeEventListener(type: 'message', listener: (event: WorkerMessage) => void): void
  removeEventListener(type: 'error' | 'messageerror', listener: (event: WorkerFailure) => void): void
  terminate(): void
}

/** Ordered delivery, independent request correlation, and instance-owned Worker disposal. */
export function createWorkerTransport(worker: WorkerEndpoint, options: WorkerTransportOptions = {}): TinymistTransport {
  const lifetime = new AbortController()
  let nextId = 1
  let stopped: Error | undefined
  let ready = false
  const pending = new Map<number, {
    rootPath: string;
    finish: EngineOperationHandle;
    resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout>
  }>()

  function stop(error: Error): void {
    if (stopped) return
    stopped = error
    lifetime.abort()
    worker.removeEventListener('message', onMessage)
    worker.removeEventListener('error', onError)
    worker.removeEventListener('messageerror', onMessageError)
    worker.terminate()
    for (const request of pending.values()) {
      clearTimeout(request.timer)
      request.finish()
      request.reject(error)
    }
    pending.clear()
    if (error instanceof EngineOperationCancelled) options.onCancel?.()
    if (error instanceof CompilerWorkerError) options.onFailure?.(error)
  }

  function onMessage({ data }: WorkerMessage): void {
    if (!data || typeof data !== 'object' || !('id' in data) ||
      typeof data.id !== 'number' || !Number.isSafeInteger(data.id)) {
      stop(new CompilerWorkerError('Compiler Worker returned an invalid response'))
      return
    }
    const request = pending.get(data.id)
    if (!request) return
    if ('type' in data && data.type === 'progress') {
      if ('progress' in data && isEngineProgress(data.progress)) request.finish.update?.(data.progress)
      return
    }
    if ('type' in data && data.type === 'workspace-files') {
      if (!('paths' in data) || !Array.isArray(data.paths) || data.paths.length > 4096 || data.paths.some((path) => typeof path !== 'string')) {
        stop(new CompilerWorkerError('Invalid compiler file request')); return
      }
      const id = data.id
      clearTimeout(request.timer)
      request.timer = setTimeout(() => stop(new CompilerWorkerError('Repository file download timed out')), options.startupTimeoutMs ?? 180_000)
      const finish = () => {
        clearTimeout(request.timer)
        request.timer = setTimeout(() => stop(new CompilerWorkerError('Compiler stopped responding after loading a dependency')), options.timeoutMs ?? 30_000)
      }
      void (options.resolveFiles?.(request.rootPath, data.paths as string[], lifetime.signal) ?? Promise.resolve([])).then(
        (files) => { if (!stopped && pending.has(id)) { finish(); worker.postMessage({ id, type: 'workspace-files', files }) } },
        (error: unknown) => { if (!stopped && pending.has(id)) { finish(); worker.postMessage({ id, type: 'workspace-files', error: error instanceof Error ? error.message : String(error) }) } }
      )
      return
    }
    if (('result' in data) === ('error' in data) || ('error' in data && typeof data.error !== 'string')) {
      stop(new CompilerWorkerError('Compiler Worker returned an invalid response'))
      return
    }
    pending.delete(data.id)
    request.finish()
    clearTimeout(request.timer)
    ready = true
    if ('error' in data) request.reject(new Error(data.error as string))
    else if ('result' in data) request.resolve(data.result)
  }

  function onError(event: WorkerFailure): void {
    stop(new CompilerWorkerError(event.message || 'Compiler Worker failed'))
  }

  function onMessageError(): void {
    stop(new CompilerWorkerError('Compiler Worker response could not be deserialized'))
  }

  worker.addEventListener('message', onMessage)
  worker.addEventListener('error', onError)
  worker.addEventListener('messageerror', onMessageError)

  return {
    request(request: SidecarRequest, signal?: AbortSignal): Promise<unknown> {
      if (signal?.aborted) return Promise.reject(signal.reason)
      if (stopped) return Promise.reject(stopped)
      const id = nextId++
      return new Promise((resolve, reject) => {
        const timeout = ready ? (options.timeoutMs ?? 30_000) : (options.startupTimeoutMs ?? 180_000)
        const timer = setTimeout(() => stop(new CompilerWorkerError(
          `Compiler stopped responding (${request.query.kind}). The compiler will restart on the next request.`
        )), timeout)
        const cancel = () => { if (pending.has(id)) stop(new EngineOperationCancelled()) }
        const cleanup = () => signal?.removeEventListener('abort', cancel)
        pending.set(id, { rootPath: request.workspace.rootPath, resolve, reject, timer, finish: cleanup })
        signal?.addEventListener('abort', cancel, { once: true })
        const finish = options.observeOperation?.({ kind: request.query.kind, cancel })
        const entry = pending.get(id)
        if (entry) entry.finish = Object.assign(() => { cleanup(); finish?.() }, { update: finish?.update })
        else { finish?.(); return }
        try { worker.postMessage({ ...request, id }) }
        catch (error) { stop(new CompilerWorkerError(error instanceof Error ? error.message : String(error))) }
      })
    },
    dispose() { stop(new Error('Compiler Worker was disposed')) }
  }
}
