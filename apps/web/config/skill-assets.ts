import { createHash } from 'node:crypto'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { parseCoreSkillCollectionCatalog } from '@tylina/agent-tools/core-skill-catalog'
import { MAX_MCP_SKILL_RESOURCE_BYTES, skillResourceMediaType, type SkillResourceManifest } from '@tylina/agent-tools/skills'

/** Publish only the existing MCP text-resource surface; binaries and helpers keep their own runtime. */
export async function buildSkillAssets() {
  const root = fileURLToPath(new URL('../../../integrations/tylina-skill/skills/', import.meta.url))
  const catalog = parseCoreSkillCollectionCatalog(await readFile(join(root, 'catalog.json')))
  const assets = new Map<string, Uint8Array<ArrayBuffer>>(), manifest: SkillResourceManifest = {
    version: 1,
    collection: catalog.descriptor,
    resources: []
  }
  const directories = [root]
  while (directories.length) {
    const directory = directories.pop()!
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) { directories.push(absolute); continue }
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      const path = relative(root, absolute).split(sep).join('/')
      if (!skillResourceMediaType(path) || (await lstat(absolute)).size > MAX_MCP_SKILL_RESOURCE_BYTES) continue
      const bytes = await readFile(absolute)
      if (bytes.length > MAX_MCP_SKILL_RESOURCE_BYTES) throw new Error(`Skill resource changed during packaging: ${path}`)
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const asset = `agent-skills/objects/${sha256}${extname(path).toLowerCase()}`
      assets.set(asset, bytes)
      manifest.resources.push({ path, asset, sha256, bytes: bytes.length })
    }
  }
  manifest.resources.sort((left, right) => left.path.localeCompare(right.path, 'en'))
  if (!manifest.resources.some((entry) => entry.path === 'typst-authoring/SKILL.md')) throw new Error('The Typst authoring core is missing')
  assets.set('agent-skills/manifest.json', new TextEncoder().encode(JSON.stringify(manifest)))
  return assets
}

export function bundledSkillAssets(): Plugin {
  let pending: ReturnType<typeof buildSkillAssets> | undefined
  const load = () => pending ??= buildSkillAssets().catch((error) => { pending = undefined; throw error })
  return { name: 'tylina-bundled-skills',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1)
        if (!path.startsWith('agent-skills/')) { next(); return }
        void load().then((assets) => {
          const bytes = assets.get(path)
          if (!bytes) { response.statusCode = 404; response.end(); return }
          response.setHeader('Content-Type', path.endsWith('.json') ? 'application/json' : 'text/plain;charset=utf-8')
          response.setHeader('Cache-Control', path === 'agent-skills/manifest.json' ? 'no-cache' : 'public, max-age=31536000, immutable')
          response.end(bytes)
        }).catch(next)
      })
    },
    async generateBundle() { for (const [fileName, source] of await load()) this.emitFile({ type: 'asset', fileName, source }) }
  }
}
