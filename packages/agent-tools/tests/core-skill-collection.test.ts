import { strToU8, zipSync } from 'fflate'
import { describe, expect, test, vi } from 'vitest'

import { sha256 } from '../src/crypto'
import {
  createCoreSkillCollectionResourceReader,
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  listCoreSkillResources,
  normalizeCoreSkillCollectionRelease,
  normalizeCoreSkillCollectionReleaseIndex,
  parseCoreSkillCollectionCatalog,
  readCoreSkillCollectionArchiveResponse,
  readCoreSkillCollectionManifestResponse,
  selectCoreSkillCollectionRelease,
  type CoreSkillCollectionRelease
} from '../src/core-skill-collection'
import { prepareCoreSkillCollectionArchive } from '../src/core-skill-archive'

const descriptor = {
  version: '0.15.0',
  minimumTylinaVersion: '0.15.0'
}

describe('core Skill collection', () => {
  test('accepts a prerelease version for a packaged development collection', () => {
    const catalog = parseCoreSkillCollectionCatalog(strToU8(JSON.stringify({
      version: 1,
      collection: {
        version: '0.15.1-alpha.2',
        minimumTylinaVersion: '0.15.0'
      },
      skills: [{ id: 'typst-authoring', dependencies: [], source: [] }],
      entrypoints: []
    })))

    expect(catalog.descriptor).toEqual({
      version: '0.15.1-alpha.2',
      minimumTylinaVersion: '0.15.0'
    })
  })

  test('accepts only exact stable official release metadata', () => {
    const release = releaseFor(12, 'a'.repeat(64))
    expect(normalizeCoreSkillCollectionRelease(release)).toEqual(release)
    expect(normalizeCoreSkillCollectionRelease({
      ...release,
      archive: { ...release.archive, url: 'https://example.com/skills.zip' }
    })).toBeNull()
    expect(normalizeCoreSkillCollectionRelease({
      ...release,
      version: '0.15.1-alpha.1'
    })).toBeNull()
    expect(normalizeCoreSkillCollectionRelease({
      ...release,
      archive: { ...release.archive, bytes: 0 }
    })).toBeNull()
  })

  test('selects the newest release compatible with an older Tylina host', () => {
    const firstCompatible = releaseFor(11, 'a'.repeat(64), '0.15.1')
    const newestCompatible = releaseFor(12, 'b'.repeat(64), '0.15.2')
    const incompatible = releaseFor(13, 'c'.repeat(64), '0.15.3', '0.15.2')
    const index = normalizeCoreSkillCollectionReleaseIndex({
      schemaVersion: 1,
      channel: 'stable',
      releases: [firstCompatible, incompatible, newestCompatible]
    })
    expect(index).not.toBeNull()
    expect(selectCoreSkillCollectionRelease({
      index: index!,
      current: descriptor,
      tylinaVersion: '0.15.0'
    })).toEqual(newestCompatible)
  })

  test('uses the minimum Tylina contract independently of collection releases', () => {
    expect(isCoreSkillCollectionCompatible(descriptor, '0.15.0')).toBe(true)
    expect(isCoreSkillCollectionCompatible(descriptor, '0.15.1-alpha.1')).toBe(true)
    expect(isCoreSkillCollectionCompatible(descriptor, '0.14.9')).toBe(false)
    expect(isNewerCoreSkillCollection({ ...descriptor, version: '0.15.1' }, descriptor))
      .toBe(true)
  })

  test('validates the complete archive before exposing one collection snapshot', async () => {
    const bytes = archive()
    const expected = releaseFor(bytes.byteLength, await sha256(bytes))
    const prepared = await prepareCoreSkillCollectionArchive({ bytes, expected })
    expect(prepared.descriptor).toEqual(descriptor)
    const byPath = new Map(prepared.files.map((file) => [file.path, file.bytes]))
    const read = createCoreSkillCollectionResourceReader({
      async read(path) {
        const value = byPath.get(path)
        if (!value) throw new Error('missing')
        return value
      }
    })
    await expect(listCoreSkillResources(read)).resolves.toEqual([
      { id: 'typst-authoring', path: 'typst-authoring/SKILL.md',
        description: 'Guidance for typst-authoring.' },
      { id: 'typst-tables', path: 'typst-tables/SKILL.md',
        description: 'Guidance for typst-tables.' }
    ])
    await expect(read({ path: 'typst-tables/SKILL.md' })).resolves.toMatchObject({
      available: true,
      content: expect.stringContaining('name: typst-tables')
    })
  })

  test('caches standard SKILL.md metadata for one immutable collection reader', async () => {
    const bytes = archive()
    const prepared = await prepareCoreSkillCollectionArchive({ bytes })
    const byPath = new Map(prepared.files.map((file) => [file.path, file.bytes]))
    const readBytes = vi.fn(async (path: string) => {
      const value = byPath.get(path)
      if (!value) throw new Error('missing')
      return value
    })
    const read = createCoreSkillCollectionResourceReader({ read: readBytes })

    const [first, second] = await Promise.all([
      listCoreSkillResources(read),
      listCoreSkillResources(read)
    ])
    const third = await listCoreSkillResources(read)

    expect(second).toEqual(first)
    expect(second).not.toBe(first)
    expect(third).toEqual(first)
    expect(third).not.toBe(first)
    expect(readBytes.mock.calls.map(([path]) => path)).toEqual([
      'skills/catalog.json',
      'skills/typst-authoring/SKILL.md',
      'skills/typst-tables/SKILL.md'
    ])
  })

  test('bounds concurrent entrypoint metadata reads without changing catalog order', async () => {
    const ids = [
      'typst-authoring',
      ...Array.from({ length: 10 }, (_, index) => `typst-domain-${index}`)
    ]
    let active = 0
    let maximumActive = 0
    const read = vi.fn(async ({ path }: { path: string }) => {
      if (path === 'catalog.json') return {
        available: true as const,
        path,
        mediaType: 'application/json' as const,
        bytes: 1,
        content: JSON.stringify({
          version: 1,
          collection: descriptor,
          skills: ids.map((id) => ({ id, dependencies: [], source: [] })),
          entrypoints: []
        })
      }
      active += 1
      maximumActive = Math.max(maximumActive, active)
      await Promise.resolve()
      active -= 1
      const id = path.split('/')[0]
      return {
        available: true as const,
        path,
        mediaType: 'text/markdown' as const,
        bytes: 1,
        content: `---\nname: ${id}\ndescription: Guidance for ${id}.\n---\n`
      }
    })

    const resources = await listCoreSkillResources(read)
    expect(resources.map(({ id }) => id)).toEqual(ids)
    expect(maximumActive).toBeGreaterThan(1)
    expect(maximumActive).toBeLessThanOrEqual(4)
  })

  test('does not retain a failed standard metadata load', async () => {
    const prepared = await prepareCoreSkillCollectionArchive({ bytes: archive() })
    const byPath = new Map(prepared.files.map((file) => [file.path, file.bytes]))
    let unavailable = true
    const read = createCoreSkillCollectionResourceReader({
      async read(path) {
        if (path === 'skills/catalog.json' && unavailable) {
          unavailable = false
          throw new Error('temporary failure')
        }
        const value = byPath.get(path)
        if (!value) throw new Error('missing')
        return value
      }
    })

    await expect(listCoreSkillResources(read)).rejects.toThrow(
      'Core Skill catalog is unavailable'
    )
    await expect(listCoreSkillResources(read)).resolves.toHaveLength(2)
  })

  test('rejects partial, mismatched, and escaping collections', async () => {
    await expect(prepareCoreSkillCollectionArchive({
      bytes: archive({ omitSkill: true })
    })).rejects.toThrow('missing typst-tables')
    const mismatched = archive({ collectionVersion: '0.15.1' })
    await expect(prepareCoreSkillCollectionArchive({
      bytes: mismatched,
      expected: releaseFor(mismatched.byteLength, await sha256(mismatched))
    })).rejects.toThrow('metadata does not match')
    await expect(prepareCoreSkillCollectionArchive({
      bytes: archive({ extra: { '../outside.md': strToU8('outside') } })
    })).rejects.toThrow('invalid path')
    await expect(prepareCoreSkillCollectionArchive({
      bytes: archive({
        extra: { 'skills/typst-authoring': strToU8('not a directory') }
      })
    })).rejects.toThrow('conflicting path')
  })

  test('bounds streamed update metadata and accepts archives without a length header', async () => {
    const bytes = archive()
    await expect(readCoreSkillCollectionArchiveResponse(
      new Response(bytes),
      bytes.byteLength
    )).resolves.toEqual(bytes)

    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(33 * 1024))
        controller.close()
      }
    })
    await expect(readCoreSkillCollectionManifestResponse(
      new Response(oversized, { status: 200 })
    )).rejects.toThrow('manifest is too large')
  })
})

function releaseFor(
  bytes: number,
  digest: string,
  version = descriptor.version,
  minimumTylinaVersion = descriptor.minimumTylinaVersion
): CoreSkillCollectionRelease {
  return {
    version,
    minimumTylinaVersion,
    archive: {
      url: `https://github.com/tylina/tylina-skill/releases/download/v${version}/tylina-skill-${version}.zip`,
      bytes,
      sha256: digest
    }
  }
}

function archive(options: {
  collectionVersion?: string
  omitSkill?: boolean
  extra?: Record<string, Uint8Array>
} = {}): Uint8Array<ArrayBuffer> {
  const skill = (name: string) => strToU8(
    `---\nname: ${name}\ndescription: Guidance for ${name}.\n---\n`
  )
  return zipSync({
    'skills/catalog.json': strToU8(JSON.stringify({
      version: 1,
      collection: {
        version: options.collectionVersion ?? descriptor.version,
        minimumTylinaVersion: descriptor.minimumTylinaVersion
      },
      skills: [
        { id: 'typst-authoring', dependencies: [], source: [] },
        { id: 'typst-tables', dependencies: ['typst-authoring'], source: [] }
      ],
      entrypoints: [{
        id: 'build-table',
        skill: 'typst-tables',
        mode: 'build',
        intent: 'create-or-edit'
      }]
    })),
    'skills/typst-authoring/SKILL.md': skill('typst-authoring'),
    'skills/typst-authoring/agents/openai.yaml': strToU8('interface: {}\n'),
    ...options.omitSkill ? {} : {
      'skills/typst-tables/SKILL.md': skill('typst-tables')
    },
    'skills/typst-tables/agents/openai.yaml': strToU8('interface: {}\n'),
    LICENSE: strToU8('MIT'),
    ...options.extra
  }, { level: 6, mtime: new Date(1980, 0, 1) }) as Uint8Array<ArrayBuffer>
}
