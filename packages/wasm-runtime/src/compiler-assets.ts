import init, { WasmCompiler } from '../generated/asset-urls.js'
import { manifestUrl, wasmUrl, fontUrls } from '../generated/asset-urls.js'
import { loadAsset } from './asset-cache'
import { downloadAssets } from './asset-downloads'
import type { EngineProgress } from '@tylina/document-intelligence/protocol'

type FontAsset = { id: string; bytes: number; sha256: string; faces: unknown[] }
type CompilerAssetManifest = {
  schemaVersion: number
  wasmBytes: number
  wasmSha256: string
  fontAssets: FontAsset[]
}
type MissingPackage = { spec: string; namespace: string; name: string; version: string }
export type WorkspaceFont = { path: string; contentsBase64: string }
export type AssetChanges = { fonts: boolean; packages: boolean }

/** Each worker owns its compiler state; verified asset bytes share Cache Storage. */
export async function loadCompilerAssets() {
  const manifest = await initializeCompilerModule()
  return new CompilerAssets(manifest.fontAssets)
}

/** Initialize the Rust/WASM module without constructing a compiler or loading fonts. */
export async function initializeCompilerModule(): Promise<CompilerAssetManifest> {
  const response = await fetch(manifestUrl, { credentials: 'same-origin', signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error('Could not load the compiler asset manifest')
  const manifest = await response.json() as CompilerAssetManifest
  if (manifest.schemaVersion !== 1) throw new Error('Unsupported compiler asset manifest')
  const bytes = await loadAsset({ url: wasmUrl, maxBytes: manifest.wasmBytes, sha256: manifest.wasmSha256 })
  await init({ module_or_path: bytes })
  return manifest
}

export class CompilerAssets {
  compiler: WasmCompiler
  private readonly fonts: Map<string, FontAsset>
  private readonly pendingFonts = new Set<string>()
  private readonly pendingPackages = new Map<string, MissingPackage>()
  private workspaceFonts: WorkspaceFont[] = []
  private failed = false

  constructor(fonts: FontAsset[]) {
    this.fonts = new Map(fonts.map((font) => [font.id, font]))
    this.compiler = this.createCompiler([])
  }

  replaceWorkspaceFonts(imported: WorkspaceFont[]): boolean {
    if (imported.length === this.workspaceFonts.length && imported.every((font, index) =>
      font.path === this.workspaceFonts[index]?.path && font.contentsBase64 === this.workspaceFonts[index]?.contentsBase64)) return false
    const next = this.createCompiler(imported)
    this.compiler.free()
    this.compiler = next
    this.workspaceFonts = imported
    this.pendingFonts.clear()
    this.pendingPackages.clear()
    this.failed = false
    return true
  }

  /** A repaired source must not wait for a dependency needed only by the old source. */
  recoverFailedQueries(): boolean {
    if (!this.failed) return false
    this.compiler.reset_asset_queries()
    this.pendingFonts.clear()
    this.pendingPackages.clear()
    this.failed = false
    return true
  }

  /** Failed downloads remain pending for a later retry. */
  async resolveMissing(publish?: (changes: AssetChanges) => void, progress?: (progress: EngineProgress) => void): Promise<AssetChanges> {
    for (const id of this.compiler.take_missing_fonts() as string[]) this.pendingFonts.add(id)
    for (const pkg of this.compiler.take_missing_packages() as MissingPackage[]) this.pendingPackages.set(pkg.spec, pkg)
    const changed = { fonts: false, packages: false }
    const total = this.pendingFonts.size + this.pendingPackages.size
    let completed = 0
    const phase = this.pendingFonts.size && this.pendingPackages.size ? 'dependencies'
      : this.pendingFonts.size ? 'fonts' : 'packages'
    if (total) progress?.({ phase, completed, total })
    const tasks: Array<() => Promise<void>> = []
    try {
      for (const id of this.pendingFonts) tasks.push(async () => {
        const font = this.fonts.get(id)
        if (!font || !fontUrls[id]) throw new Error('Compiler requested an unknown font asset')
        await loadAsset({ url: fontUrls[id], maxBytes: font.bytes, sha256: font.sha256,
          validate: (bytes) => this.compiler.install_font(id, bytes) })
        this.pendingFonts.delete(id)
        changed.fonts = true
        progress?.({ phase, completed: ++completed, total })
      })
      for (const [spec, pkg] of this.pendingPackages) tasks.push(async () => {
        if (pkg.namespace !== 'preview') throw new Error(`The browser cannot download ${spec}: only the preview registry is configured`)
        const url = new URL(`${encodeURIComponent(pkg.name)}-${encodeURIComponent(pkg.version)}.tar.gz`, 'https://packages.typst.org/preview/').href
        await loadAsset({ url, maxBytes: 64 * 1024 * 1024,
          validate: (bytes) => this.compiler.install_package_archive(spec, bytes) })
        this.pendingPackages.delete(spec)
        changed.packages = true
        progress?.({ phase, completed: ++completed, total })
      })
      await downloadAssets(tasks)
    } catch (error) {
      this.failed = true
      throw error
    } finally {
      // A later failed download must not hide bytes already installed successfully.
      if (changed.fonts || changed.packages) publish?.(changed)
    }
    return changed
  }

  dispose() { this.compiler.free() }

  private createCompiler(imported: WorkspaceFont[]) {
    const compiler = new WasmCompiler()
    try {
      compiler.register_font_catalog([...this.fonts.values()].map(({ id, faces }) => ({ id, faces })))
      for (const font of imported) {
        compiler.add_font(Uint8Array.from(atob(font.contentsBase64), (character) => character.charCodeAt(0)))
      }
    } catch (error) { compiler.free(); throw error }
    return compiler
  }
}

export function isFontPath(path: string): boolean {
  return ['.otf', '.ttf', '.ttc'].some((extension) => path.toLowerCase().endsWith(extension))
}
