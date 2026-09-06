import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { HELP_DOCUMENTS, type HelpDocumentAsset } from '@tylina/editor-host/help-documents'

const moduleId = 'virtual:tylina-help'

export async function buildHelpAssets() {
  const assets = new Map<string, Uint8Array>(), catalog: HelpDocumentAsset[] = []
  for (const locale of ['en', 'zh-CN'] as const) {
    const files: Record<string, string> = {}
    for (const document of HELP_DOCUMENTS) {
      const url = new URL(`../../desktop/resources/help/${locale}/${document.fileName}`, import.meta.url)
      files[document.fileName] = await readFile(url, 'utf8')
    }
    const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, locale, files }))
    if (bytes.length > 512 * 1024) throw new Error('The packaged Help exceeds its language bundle budget')
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const asset = `assets/tylina-help-${locale}-${sha256}.json`
    assets.set(asset, bytes)
    catalog.push({ locale, asset, sha256, bytes: bytes.length })
  }
  return { assets, catalog }
}

export function bundledHelpAssets(): Plugin {
  let pending: ReturnType<typeof buildHelpAssets> | undefined
  const load = () => pending ??= buildHelpAssets().catch((error) => { pending = undefined; throw error })
  return { name: 'tylina-bundled-help',
    resolveId(id) { if (id === moduleId) return `\0${moduleId}` },
    async load(id) {
      if (id !== `\0${moduleId}`) return
      for (const locale of ['en', 'zh-CN']) for (const document of HELP_DOCUMENTS) {
        this.addWatchFile(fileURLToPath(new URL(`../../desktop/resources/help/${locale}/${document.fileName}`, import.meta.url)))
      }
      return `export default ${JSON.stringify((await load()).catalog)}`
    },
    watchChange() { pending = undefined },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1)
        if (!path.startsWith('assets/tylina-help-')) { next(); return }
        void load().then(({ assets }) => {
          const bytes = assets.get(path)
          if (!bytes) { response.statusCode = 404; response.end(); return }
          response.setHeader('Content-Type', 'application/json')
          response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
          response.end(bytes)
        }).catch(next)
      })
    },
    async generateBundle() { for (const [fileName, source] of (await load()).assets) this.emitFile({ type: 'asset', fileName, source }) }
  }
}
