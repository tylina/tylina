import { strToU8, zipSync } from 'fflate'
import { describe, expect, test, vi } from 'vitest'

import { sha256 } from '@tylina/agent-tools/crypto'
import type {
  CoreSkillCollectionDescriptor,
  CoreSkillCollectionRelease
} from '@tylina/agent-tools/core-skill-collection'
import type {
  PreparedCoreSkillCollection
} from '@tylina/agent-tools/core-skill-archive'
import type {
  BrowserCoreSkillCollectionStorage
} from '../src/agent/core-skill-storage'
import { createBrowserCoreSkillCollection } from '../src/agent/core-skill-collection'

describe('browser core Skill collection updates', () => {
  test('installs one complete collection and pins the current host until reload', async () => {
    const storage = createMemoryStorage()
    const archive = collectionArchive('0.15.1', 'Updated core', true)
    const release = await releaseFor(archive, '0.15.1')
    const packaged = await packagedAssets()
    const requestMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.href === 'https://updates.test/latest.json') {
        return Response.json({
          schemaVersion: 1,
          channel: 'stable',
          releases: [release]
        })
      }
      if (url.href === release.archive.url) {
        return new Response(archive, {
          status: 200,
          headers: { 'content-length': String(archive.byteLength) }
        })
      }
      const asset = packaged.get(url.pathname.slice('/app/'.length))
      return new Response(asset, { status: asset ? 200 : 404 })
    })
    const request = requestMock as typeof fetch

    const first = await createBrowserCoreSkillCollection({
      baseUrl: new URL('https://tylina.test/app/'),
      storageName: 'test',
      tylinaVersion: '0.15.0',
      request,
      storage,
      manifestUrl: 'https://updates.test/latest.json'
    })
    expect(first.descriptor.version).toBe('0.15.0')
    await expect(first.checkForUpdate()).resolves.toBe(true)
    await expect(first.checkForUpdate()).resolves.toBe(false)
    expect(requestMock.mock.calls.filter(([input]) =>
      String(input) === release.archive.url
    )).toHaveLength(1)
    expect(first.descriptor.version).toBe('0.15.0')
    await expect(first.read({ path: 'typst-authoring/SKILL.md' }))
      .resolves.toMatchObject({
        available: true,
        content: expect.stringContaining('Packaged core')
      })
    first.dispose()

    const second = await createBrowserCoreSkillCollection({
      baseUrl: new URL('https://tylina.test/app/'),
      storageName: 'test',
      tylinaVersion: '0.15.0',
      request,
      storage,
      manifestUrl: 'https://updates.test/latest.json'
    })
    expect(second.descriptor.version).toBe('0.15.1')
    await expect(second.read({ path: 'typst-authoring/SKILL.md' }))
      .resolves.toMatchObject({
        available: true,
        content: expect.stringContaining('Updated core')
      })
    await expect(second.list()).resolves.toContainEqual({
      id: 'typst-future-domain',
      path: 'typst-future-domain/SKILL.md'
    })
    second.dispose()
  })
})

function createMemoryStorage(): BrowserCoreSkillCollectionStorage {
  const collections = new Map<string, CoreSkillCollectionDescriptor>()
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  let active: string | null = null
  return {
    async loadActive() {
      return active ? structuredClone(collections.get(active) ?? null) : null
    },
    async read(version, path, limit) {
      const bytes = files.get(`${version}\u0000${path}`)
      if (!bytes || bytes.byteLength > limit) throw new Error('missing')
      return new Uint8Array(bytes)
    },
    async has(version, paths) {
      return paths.every((path) => files.has(`${version}\u0000${path}`))
    },
    async install(collection: PreparedCoreSkillCollection) {
      for (const file of collection.files) {
        files.set(`${collection.descriptor.version}\u0000${file.path}`, file.bytes)
      }
      collections.set(collection.descriptor.version, collection.descriptor)
      active = collection.descriptor.version
    },
    dispose() {}
  }
}

async function packagedAssets(): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const catalog = strToU8(JSON.stringify(catalogValue('0.15.0', false)))
  const core = skill('typst-authoring', 'Packaged core')
  const resources = [
    { path: 'catalog.json', bytes: catalog },
    { path: 'typst-authoring/SKILL.md', bytes: core }
  ]
  const assets = new Map<string, Uint8Array<ArrayBuffer>>()
  const manifestResources = []
  for (const resource of resources) {
    const digest = await sha256(resource.bytes)
    const asset = `agent-skills/objects/${digest}.md`
    assets.set(asset, resource.bytes)
    manifestResources.push({
      path: resource.path,
      asset,
      bytes: resource.bytes.byteLength,
      sha256: digest
    })
  }
  assets.set('agent-skills/manifest.json', new TextEncoder().encode(JSON.stringify({
    version: 1,
    collection: {
      version: '0.15.0',
      minimumTylinaVersion: '0.15.0'
    },
    resources: manifestResources
  })))
  return assets
}

function collectionArchive(
  version: string,
  coreDescription: string,
  includeFuture: boolean
): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {
    'skills/catalog.json': strToU8(JSON.stringify(catalogValue(version, includeFuture))),
    'skills/typst-authoring/SKILL.md': skill('typst-authoring', coreDescription),
    'skills/typst-authoring/agents/openai.yaml': strToU8('interface: {}\n'),
    LICENSE: strToU8('MIT')
  }
  if (includeFuture) {
    files['skills/typst-future-domain/SKILL.md'] = skill(
      'typst-future-domain',
      'Future guidance'
    )
    files['skills/typst-future-domain/agents/openai.yaml'] = strToU8('interface: {}\n')
  }
  return zipSync(files, {
    level: 6,
    mtime: new Date(1980, 0, 1)
  }) as Uint8Array<ArrayBuffer>
}

function catalogValue(version: string, includeFuture: boolean) {
  return {
    version: 1,
    collection: { version, minimumTylinaVersion: '0.15.0' },
    skills: [
      { id: 'typst-authoring', dependencies: [], source: [] },
      ...includeFuture
        ? [{
            id: 'typst-future-domain',
            dependencies: ['typst-authoring'],
            source: []
          }]
        : []
    ],
    entrypoints: []
  }
}

function skill(name: string, description: string): Uint8Array<ArrayBuffer> {
  return strToU8(
    `---\nname: ${name}\ndescription: ${description}.\n---\n`
  ) as Uint8Array<ArrayBuffer>
}

async function releaseFor(
  archive: Uint8Array<ArrayBuffer>,
  version: string
): Promise<CoreSkillCollectionRelease> {
  return {
    version,
    minimumTylinaVersion: '0.15.0',
    archive: {
      url: `https://github.com/tylina/tylina-skill/releases/download/v${version}/tylina-skill-${version}.zip`,
      bytes: archive.byteLength,
      sha256: await sha256(archive)
    }
  }
}
