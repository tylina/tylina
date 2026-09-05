/// <reference lib="webworker" />
import type { SidecarServeRequest } from '@tylina/document-intelligence/protocol'
import init, { WasmCompiler } from '../generated/tylina_tinymist.js'
import { manifestUrl, wasmUrl, fontUrls } from '../generated/asset-urls.js'
import { loadAsset } from './asset-cache'

type FontAsset = { id: string; bytes: number; sha256: string; faces: unknown[] }
type MissingPackage = { spec: string; namespace: string; name: string; version: string }
const worker = self as unknown as DedicatedWorkerGlobalScope
const pendingFonts = new Set<string>()
const pendingPackages = new Map<string, MissingPackage>()
let workspaceFonts: Array<{ path: string; contentsBase64: string }> = []
let runtime: Promise<{ compiler: WasmCompiler; fonts: Map<string, FontAsset> }> | undefined
let queue = Promise.resolve()

async function initialize() {
  const response = await fetch(manifestUrl, { credentials: 'omit' })
  if (!response.ok) throw new Error('Could not load the compiler asset manifest')
  const manifest = await response.json() as {
    schemaVersion: number; wasmBytes: number; wasmSha256: string; fontAssets: FontAsset[]
  }
  if (manifest.schemaVersion !== 1) throw new Error('Unsupported compiler asset manifest')
  const bytes = await loadAsset({ url: wasmUrl, maxBytes: manifest.wasmBytes, sha256: manifest.wasmSha256 })
  await init({ module_or_path: bytes })
  const compiler = new WasmCompiler()
  try { compiler.register_font_catalog(manifest.fontAssets.map(({ id, faces }) => ({ id, faces }))) }
  catch (error) { compiler.free(); throw error }
  return { compiler, fonts: new Map(manifest.fontAssets.map((font) => [font.id, font])) }
}

async function downloadPending(compiler: WasmCompiler, fonts: Map<string, FontAsset>) {
  for (const id of pendingFonts) {
    const font = fonts.get(id)
    if (!font || !fontUrls[id]) throw new Error('Compiler requested an unknown font asset')
    await loadAsset({ url: fontUrls[id], maxBytes: font.bytes, sha256: font.sha256,
      validate: (bytes) => compiler.install_font(id, bytes) })
    pendingFonts.delete(id)
  }
  for (const [spec, pkg] of pendingPackages) {
    if (pkg.namespace !== 'preview') throw new Error(`The browser cannot download ${spec}: only the preview registry is configured`)
    const url = new URL(`${encodeURIComponent(pkg.name)}-${encodeURIComponent(pkg.version)}.tar.gz`, 'https://packages.typst.org/preview/').href
    await loadAsset({ url, maxBytes: 64 * 1024 * 1024,
      validate: (bytes) => compiler.install_package_archive(spec, bytes) })
    pendingPackages.delete(spec)
  }
}

async function request(message: SidecarServeRequest) {
  let ready: Awaited<ReturnType<typeof initialize>>
  try { ready = await (runtime ??= initialize()) }
  catch (error) { runtime = undefined; throw error }
  const imported = message.workspace.resources.filter(({ path }) =>
    ['.otf', '.ttf', '.ttc'].some((extension) => path.toLowerCase().endsWith(extension)))
  if (imported.length !== workspaceFonts.length || imported.some((font, index) =>
    font.path !== workspaceFonts[index]?.path || font.contentsBase64 !== workspaceFonts[index]?.contentsBase64)) {
    const next = new WasmCompiler()
    try {
      next.register_font_catalog([...ready.fonts.values()].map(({ id, faces }) => ({ id, faces })))
      for (const font of imported) {
        const data = atob(font.contentsBase64)
        next.add_font(Uint8Array.from(data, (character) => character.charCodeAt(0)))
      }
    } catch (error) { next.free(); throw error }
    ready.compiler.free()
    ready.compiler = next
    workspaceFonts = imported
    pendingFonts.clear()
    pendingPackages.clear()
  }
  const { compiler, fonts } = ready
  // Failed downloads remain pending and can be retried by the next request.
  await downloadPending(compiler, fonts)
  for (let attempt = 0; attempt < 64; attempt++) {
    const result = JSON.parse(compiler.request(JSON.stringify(message))) as unknown
    for (const id of compiler.take_missing_fonts() as string[]) pendingFonts.add(id)
    for (const pkg of compiler.take_missing_packages() as MissingPackage[]) pendingPackages.set(pkg.spec, pkg)
    if (!pendingFonts.size && !pendingPackages.size) return result
    await downloadPending(compiler, fonts)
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
