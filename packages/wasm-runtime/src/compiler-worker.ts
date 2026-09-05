/// <reference lib="webworker" />
import type { SidecarServeRequest } from '@tylina/document-intelligence/protocol'
import { loadCompilerAssets, isFontPath } from './compiler-assets'

const worker = self as unknown as DedicatedWorkerGlobalScope
let runtime: ReturnType<typeof loadCompilerAssets> | undefined
let queue = Promise.resolve()

async function request(message: SidecarServeRequest) {
  let ready: Awaited<ReturnType<typeof loadCompilerAssets>>
  try { ready = await (runtime ??= loadCompilerAssets()) }
  catch (error) { runtime = undefined; throw error }
  ready.replaceWorkspaceFonts(message.workspace.resources.filter(({ path }) => isFontPath(path)))
  ready.recoverFailedQueries()
  for (let attempt = 0; attempt < 64; attempt++) {
    const result = JSON.parse(ready.compiler.request(JSON.stringify(message))) as unknown
    const changed = await ready.resolveMissing()
    if (!changed.fonts && !changed.packages) return result
  }
  throw new Error('The document exceeded the dependency resolution limit')
}

worker.addEventListener('message', ({ data }: MessageEvent<SidecarServeRequest>) => {
  // Each instance serializes requests; asynchronous fetches cannot reorder revisions.
  queue = queue.then(async () => {
    try { worker.postMessage(await request(data)) }
    catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      worker.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
    }
  })
  // A trapped WASM instance must fail the transport and be replaced, never reused.
  void queue.catch((error: unknown) => setTimeout(() => { throw error }, 0))
})
