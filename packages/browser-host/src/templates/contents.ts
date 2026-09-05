import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { loadAsset } from '@tylina/wasm-runtime/assets'
import { prepareTemplatePackage } from '@tylina/wasm-runtime/templates'
import { DOCUMENTATION_FILE_NAMES } from '@tylina/templates/inspection-content'
import { unpackWorkspace } from '../workspace/archive'
import type { ImportedFile } from '../workspace/bytes'
import type { createBrowserTemplateCatalog } from './catalog'

export interface PreparedBrowserTemplate {
  template: TemplateCatalogPackage
  entrypoint: string
  files: ImportedFile[]
  manifest: ImportedFile | null
  documentation: ImportedFile | null
}

/** Gallery and Agent share trusted resolution and a bounded cache of complete template directories. */
export function createTemplatePreparation(catalog: ReturnType<typeof createBrowserTemplateCatalog>, baseUrl: URL, lifetime: AbortSignal) {
  const cache = new Map<string, { value: PreparedBrowserTemplate; bytes: number }>()
  lifetime.addEventListener('abort', () => cache.clear(), { once: true })
  return async (spec: string, signal?: AbortSignal): Promise<PreparedBrowserTemplate> => {
    const operation = signal ? AbortSignal.any([signal, lifetime]) : lifetime
    operation.throwIfAborted()
    const { template, asset } = await catalog.resolveSpec(spec)
    operation.throwIfAborted()
    const key = asset?.archive.sha256 ?? template.spec
    const cached = cache.get(key)
    if (cached) { cache.delete(key); cache.set(key, cached); return cached.value }
    const contents = asset
      ? await unpackWorkspace(await loadAsset({ url: new URL(asset.archive.path, baseUrl).href,
        maxBytes: asset.archive.bytes, sha256: asset.archive.sha256, signal: operation }), operation)
      : await prepareTemplatePackage(template, operation)
    operation.throwIfAborted()
    const value: PreparedBrowserTemplate = { template, files: contents.files,
      entrypoint: 'entrypoint' in contents ? contents.entrypoint : template.template.entrypoint,
      manifest: 'manifest' in contents ? contents.manifest : contents.files.find((file) => file.path === 'typst.toml') ?? null,
      documentation: 'documentation' in contents ? contents.documentation
        : DOCUMENTATION_FILE_NAMES.map((path) => contents.files.find((file) => file.path === path)).find(Boolean) ?? null }
    const bytes = [...value.files, ...(value.manifest ? [value.manifest] : []), ...(value.documentation ? [value.documentation] : [])]
      .reduce((sum, file) => sum + file.bytes.length, 0)
    if (bytes <= 32 * 1024 * 1024) {
      cache.set(key, { value, bytes })
      let total = [...cache.values()].reduce((sum, entry) => sum + entry.bytes, 0)
      for (const [key, entry] of cache) {
        if (total <= 32 * 1024 * 1024 && cache.size <= 4) break
        total -= entry.bytes; cache.delete(key)
      }
    }
    return value
  }
}
