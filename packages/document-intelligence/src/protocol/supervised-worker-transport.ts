import type { WorkspaceState } from '../index'
import type { SidecarRequest } from './sidecar-request'
import type { TinymistTransport } from './tinymist-client'
import { CompilerWorkerError, createWorkerTransport, type WorkerEndpoint, type WorkerTransportOptions } from './worker-transport'

type WorkspaceIdentity = Pick<WorkspaceState, 'rootPath' | 'mainFilePath'>
const keyOf = ({ rootPath, mainFilePath }: WorkspaceIdentity) => JSON.stringify([rootPath, mainFilePath])

/** Own the compiler lifetime independently of any request queue or document revision. */
export function createSupervisedWorkerTransport(
  createWorker: () => WorkerEndpoint,
  options: WorkerTransportOptions = {}
): TinymistTransport {
  let transport: TinymistTransport | undefined
  let activeKey: string | undefined
  let generation = 0
  let disposed = false

  function reset() {
    generation++
    const previous = transport
    transport = undefined
    previous?.dispose()
  }

  function start(): TinymistTransport {
    if (transport) return transport
    const instance = createWorkerTransport(createWorker(), {
      ...options,
      onCancel() {
        if (transport === instance) reset()
        options.onCancel?.()
      },
      onFailure(error) {
        if (transport === instance) reset()
        options.onFailure?.(error)
      }
    })
    transport = instance
    return instance
  }

  function isCurrent(request: SidecarRequest): boolean {
    return !disposed && (activeKey === undefined || keyOf(request.workspace) === activeKey)
  }

  return {
    activateWorkspace(workspace: WorkspaceIdentity) {
      if (disposed) return
      const key = keyOf(workspace)
      if (activeKey === key) return
      activeKey = key
      reset()
    },
    async request(request, signal) {
      signal?.throwIfAborted()
      if (!isCurrent(request)) throw new Error(disposed ? 'Compiler was disposed' : 'Document is no longer active')
      const instance = start()
      const requestGeneration = generation
      try { return await instance.request(request, signal) }
      catch (error) {
        // Only presentation is automatically retried, once, with a fresh full frame.
        // Editing tools never replay plans, and obsolete work never revives a previous document.
        if (!(error instanceof CompilerWorkerError) || !isCurrent(request) ||
          generation !== requestGeneration + 1 || request.query.kind !== 'compileToIncrementalSvgFrame') throw error
        signal?.throwIfAborted()
        return start().request({ ...request, query: { ...request.query, full: true } }, signal)
      }
    },
    dispose() { if (!disposed) { disposed = true; reset() } }
  }
}
