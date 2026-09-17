import { strToU8, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'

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
    const compatible = releaseFor(12, 'a'.repeat(64), '0.15.1')
    const current = releaseFor(13, 'b'.repeat(64), '0.16.0', '0.16.0')
    const index = normalizeCoreSkillCollectionReleaseIndex({
      schemaVersion: 1,
      channel: 'stable',
      releases: [compatible, current]
    })
    expect(index).not.toBeNull()
    expect(selectCoreSkillCollectionRelease({
      index: index!,
      current: descriptor,
      tylinaVersion: '0.15.0'
    })).toEqual(compatible)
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
      { id: 'typst-authoring', path: 'typst-authoring/SKILL.md' },
      { id: 'typst-tables', path: 'typst-tables/SKILL.md' }
    ])
    await expect(read({ path: 'typst-tables/SKILL.md' })).resolves.toMatchObject({
      available: true,
      content: expect.stringContaining('name: typst-tables')
    })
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
