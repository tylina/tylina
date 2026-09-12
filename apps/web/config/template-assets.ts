import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { zipSync } from 'fflate'
import { loadBundledSlideThemeCatalog, createBundledSlideThemeResolver } from '@tylina/templates/node/bundled-slides'
import { loadBundledScenarioCatalog, createBundledScenarioResolver } from '@tylina/templates/node/bundled-scenarios'
import { scanTemplateDirectory } from '@tylina/templates/node/directory-scaffold'
import type { BundledTemplateAsset } from '@tylina/templates/assets'

const root = fileURLToPath(new URL('../../../', import.meta.url))

/** Package the same trusted directories that Desktop copies. Source assets are
 * fetched only after selection; neither catalog browsing nor startup loads ZIPs. */
export async function buildBundledTemplateAssets() {
  const skillsRootPath = join(root, 'integrations/tylina-skill/skills')
  const preview = join(root, 'integrations/tylina-skill/resources/template-previews')
  const [slides, scenarios] = await Promise.all([
    loadBundledSlideThemeCatalog({ skillsRootPath, previewRootPath: join(preview, 'slides') }),
    loadBundledScenarioCatalog({ skillsRootPath, previewRootPath: join(preview, 'scenarios') })
  ])
  const resolveSlides = createBundledSlideThemeResolver({ skillsRootPath, loadCatalog: async () => slides })
  const resolveScenario = createBundledScenarioResolver({ skillsRootPath, loadCatalog: async () => scenarios })
  const assets = new Map<string, Uint8Array>()
  const catalog: BundledTemplateAsset[] = []
  for (const template of [...slides, ...scenarios]) {
    const resolved = await (template.source === 'tylina-slides' ? resolveSlides : resolveScenario)(template)
    const inventory = await scanTemplateDirectory(resolved.templateRootPath)
    if (inventory.length > 4096) throw new Error(`Too many files in ${template.spec}`)
    const files: Record<string, Uint8Array> = Object.create(null)
    let total = 0
    for (const entry of inventory) {
      const bytes = await readFile(entry.sourcePath)
      total += bytes.length
      if (bytes.length > 64 * 1024 * 1024 || total > 128 * 1024 * 1024) {
        throw new Error(`Template exceeds the browser workspace size limit: ${template.spec}`)
      }
      files[entry.relativeSegments.join('/')] = bytes
    }
    if (!files[resolved.entryPath]) throw new Error(`Missing template entrypoint: ${template.spec}`)
    const bytes = zipSync(files, { level: 6, mtime: new Date(1980, 0, 1) })
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const path = `web-templates/${sha256}.zip`
    assets.set(path, bytes)
    catalog.push({ template, archive: { path, sha256, bytes: bytes.length } })
  }
  assets.set('web-templates/catalog.json', new TextEncoder().encode(JSON.stringify(catalog)))
  return assets
}

export function bundledTemplateAssets(): Plugin {
  let pending: ReturnType<typeof buildBundledTemplateAssets> | undefined
  const load = () => pending ??= buildBundledTemplateAssets().catch((error) => { pending = undefined; throw error })
  return {
    name: 'tylina-bundled-templates',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1)
        if (!path.startsWith('web-templates/')) { next(); return }
        void load().then((assets) => {
          const data = assets.get(path)
          if (!data) { response.statusCode = 404; response.end(); return }
          response.setHeader('Content-Type', path.endsWith('.json') ? 'application/json' : 'application/zip')
          response.setHeader('Cache-Control', path.endsWith('.json') ? 'no-cache' : 'public, max-age=31536000, immutable')
          response.end(data)
        }).catch(next)
      })
    },
    async generateBundle() {
      for (const [fileName, source] of await load()) this.emitFile({ type: 'asset', fileName, source })
    }
  }
}
