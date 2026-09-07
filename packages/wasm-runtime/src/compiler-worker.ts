/// <reference lib="webworker" />
import type { SidecarServeRequest, EngineProgress } from '@tylina/document-intelligence/protocol'
import { loadCompilerAssets, isFontPath } from './compiler-assets'

const worker = self as unknown as DedicatedWorkerGlobalScope
let runtime: ReturnType<typeof loadCompilerAssets> | undefined
let queue = Promise.resolve()
type RemoteFile = { path: string; contentsBase64: string }
const fileRequests = new Map<number, { resolve(files: RemoteFile[]): void; reject(error: Error): void }>()
function resolveFiles(id: number, paths: string[]): Promise<RemoteFile[]> {
  return new Promise((resolve, reject) => {
    fileRequests.set(id, { resolve, reject })
    worker.postMessage({ id, type: 'workspace-files', paths })
  })
}

async function request(message: SidecarServeRequest) {
  const progress = (progress: EngineProgress) => worker.postMessage({ id: message.id, type: 'progress', progress })
  let ready: Awaited<ReturnType<typeof loadCompilerAssets>>
  if (!runtime) progress({ phase: 'initializing' })
  try { ready = await (runtime ??= loadCompilerAssets()) }
  catch (error) { runtime = undefined; throw error }
  ready.replaceWorkspaceFonts(message.workspace.resources.filter(({ path }) => isFontPath(path)))
  ready.recoverFailedQueries()
  for (let attempt = 0; attempt < 64; attempt++) {
    progress({ phase: 'running' })
    const result = JSON.parse(ready.compiler.request(JSON.stringify(message))) as unknown
    const missing = ready.compiler.take_missing_files() as string[]
    if (missing.length) progress({ phase: 'files', completed: 0, total: missing.length })
    const files = missing.length ? await resolveFiles(message.id, missing) : []
    const present = new Set([...message.workspace.files, ...message.workspace.resources].map((file) => file.path))
    const additions = files.filter((file) => !present.has(file.path))
    message.workspace.resources.push(...additions)
    const changed = await ready.resolveMissing(undefined, progress)
    if (!additions.length && !changed.fonts && !changed.packages) return result
  }
  throw new Error('The document exceeded the dependency resolution limit')
}

worker.addEventListener('message', ({ data }: MessageEvent<SidecarServeRequest | { id: number; type: 'workspace-files'; files?: RemoteFile[]; error?: string }>) => {
  if ('type' in data && data.type === 'workspace-files') {
    const pending = fileRequests.get(data.id)
    fileRequests.delete(data.id)
    if (data.error) pending?.reject(new Error(data.error)); else pending?.resolve(data.files ?? [])
    return
  }
  const requestMessage = data as SidecarServeRequest
  worker.postMessage({ id: data.id, type: 'progress', progress: { phase: 'queued' } })
  // Each instance serializes requests; asynchronous fetches cannot reorder revisions.
  queue = queue.then(async () => {
    try { worker.postMessage(await request(requestMessage)) }
    catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      worker.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
    }
  })
  // A trapped WASM instance must fail the transport and be replaced, never reused.
  void queue.catch((error: unknown) => setTimeout(() => { throw error }, 0))
})
