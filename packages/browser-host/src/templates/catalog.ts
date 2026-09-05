import { loadAsset } from '@tylina/wasm-runtime/assets'
import { createTemplateCatalog, normalizeTemplateCatalogPackage, type TemplateCatalogSnapshot } from '@tylina/templates/catalog'
import type { BundledTemplateAsset } from '@tylina/templates/assets'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

export function createBrowserTemplateCatalog(baseUrl: URL, signal?: AbortSignal) {
  let bundled: Promise<BundledTemplateAsset[]> | undefined
  let catalog: { expires: number; pending: Promise<TemplateCatalogSnapshot> } | undefined
  const loadBundled = () => bundled ??= loadAsset({ url: new URL('web-templates/catalog.json', baseUrl).href,
    maxBytes: 4 * 1024 * 1024, networkFirst: true, signal,
    validate: (bytes) => { parseBundled(bytes) }
  }).then(parseBundled).catch((error) => { bundled = undefined; throw error })
  const loadSnapshot = () => {
    if (catalog && catalog.expires > Date.now()) return catalog.pending
    const pending = Promise.allSettled([
      loadBundled(),
      loadAsset({ url: 'https://packages.typst.org/preview/index.json', maxBytes: 8 * 1024 * 1024,
        networkFirst: true, signal, validate: (bytes) => { parseIndex(bytes) }
      }).then((bytes) => createTemplateCatalog(parseIndex(bytes)))
    ]).then(([bundled, universe]) => {
      if (bundled.status === 'rejected' && universe.status === 'rejected') throw bundled.reason
      return { templates: [...(bundled.status === 'fulfilled' ? bundled.value.map((item) => item.template) : []),
        ...(universe.status === 'fulfilled' ? universe.value : [])],
      unavailableSources: [...(bundled.status === 'rejected' ? ['tylina-slides', 'tylina-scenarios'] as const : []),
        ...(universe.status === 'rejected' ? ['typst-universe'] as const : [])] }
    }).catch((error) => { catalog = undefined; throw error })
    catalog = { pending, expires: Date.now() + 5 * 60_000 }
    return pending
  }
  const loadCatalog = async () => (await loadSnapshot()).templates
  const resolveSpec = async (spec: string) => {
    const asset = (await loadBundled().catch(() => [])).find((item) => item.template.spec === spec)
    if (asset) return { template: asset.template, asset }
    const template = (await loadCatalog()).find((item) => item.spec === spec)
    if (!template) throw new Error('This exact template is unavailable in the current catalog')
    return { template, asset: null }
  }
  return { loadBundled, loadCatalog, loadSnapshot, resolveSpec, async resolve(template: TemplateCatalogPackage) {
    // Resolve by exact spec from our catalog, never trust caller-provided download paths.
    if (template.source !== 'typst-universe') {
      const asset = (await loadBundled()).find((item) => item.template.spec === template.spec)
      if (!asset) throw new Error('This template is no longer in the bundled catalog')
      return { template: asset.template, asset }
    }
    const trusted = (await loadCatalog()).find((item) => item.spec === template.spec && item.source === 'typst-universe')
    if (!trusted) throw new Error('This template is no longer in the Typst Universe catalog')
    return { template: trusted, asset: null }
  } }
}

function parseIndex(bytes: Uint8Array) {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
  if (!Array.isArray(value)) throw new Error('Invalid Typst template catalog')
  return value
}

function parseBundled(bytes: Uint8Array): BundledTemplateAsset[] {
  return parseIndex(bytes).map((value) => {
    const template = normalizeTemplateCatalogPackage(value?.template)
    const archive = value?.archive
    if (template.source === 'typst-universe' || !archive || typeof archive.sha256 !== 'string' || !/^[\da-f]{64}$/u.test(archive.sha256) ||
      archive.path !== `web-templates/${archive.sha256}.zip` || !Number.isSafeInteger(archive.bytes) || archive.bytes <= 0 || archive.bytes > 64 * 1024 * 1024) {
      throw new Error('Invalid bundled template asset')
    }
    return { template, archive }
  })
}
