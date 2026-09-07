import { EngineOperationCancelled } from './engine-operation'
import type { SidecarRequest } from './sidecar-request'
import type { TinymistTransport } from './tinymist-client'

export type WorkspaceFileResolver = (rootPath: string, paths: string[], signal: AbortSignal) =>
  Promise<Array<{ path: string; contentsBase64: string }>>

/** Resolve compiler-reported dependencies without granting the compiler host filesystem access. */
export function createWorkspaceFileTransport(transport: TinymistTransport, resolveFiles: WorkspaceFileResolver): TinymistTransport {
  const lifetime = new AbortController()
  const pending = new Set<(error: Error) => void>()
  let queue = Promise.resolve()

  async function run(request: SidecarRequest, signal: AbortSignal): Promise<unknown> {
    for (let attempt = 0; attempt < 64; attempt++) {
      signal.throwIfAborted()
      const result = await transport.request(request, signal)
      signal.throwIfAborted()
      if (!result || typeof result !== 'object' || !('workspaceFilesRequired' in result)) return result
      const paths = result.workspaceFilesRequired
      if (!Array.isArray(paths) || !paths.length || paths.length > 4096 || paths.some((path) => typeof path !== 'string') ||
        !('response' in result) || !result.response || typeof result.response !== 'object') {
        throw new Error('Invalid compiler workspace file request')
      }
      const original = result.response
      if (('result' in original) === ('error' in original) || ('error' in original && typeof original.error !== 'string')) {
        throw new Error('Invalid compiler dependency response')
      }
      const requested = new Set<string>(paths)
      const files = await resolveFiles(request.workspace.rootPath, [...requested], signal)
      signal.throwIfAborted()
      const present = new Set([...request.workspace.files, ...request.workspace.resources].map(({ path }) => path))
      const additions: SidecarRequest['workspace']['resources'] = []
      for (const file of files) {
        if (!requested.has(file.path)) throw new Error('The filesystem returned an unrequested workspace file')
        if (!present.has(file.path)) {
          additions.push({ ...file })
          present.add(file.path)
        }
      }
      if (!additions.length) {
        if ('error' in original) throw new Error(original.error as string)
        return (original as { result: unknown }).result
      }
      request.workspace.resources.push(...additions)
    }
    throw new Error('The document exceeded the dependency resolution limit')
  }

  return {
    request(request, requestSignal) {
      const signal = requestSignal ? AbortSignal.any([lifetime.signal, requestSignal]) : lifetime.signal
      if (signal.aborted) return Promise.reject(signal.reason)
      const snapshot: SidecarRequest = { ...request, workspace: { ...request.workspace,
        allowWorkspaceDisk: false, resolveWorkspaceFiles: true,
        files: request.workspace.files.map((file) => ({ ...file })),
        resources: request.workspace.resources.map((file) => ({ ...file })) } }
      return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason)
        pending.add(reject)
        signal.addEventListener('abort', abort, { once: true })
        // A complete dependency round trip is one operation; later revisions cannot overtake it.
        queue = queue.then(() => run(snapshot, signal)).then(resolve, reject).finally(() => {
          pending.delete(reject); signal.removeEventListener('abort', abort)
        })
      })
    },
    dispose() {
      if (lifetime.signal.aborted) return
      const error = new EngineOperationCancelled()
      lifetime.abort(error)
      for (const reject of pending) reject(error)
      pending.clear()
      transport.dispose()
    }
  }
}
