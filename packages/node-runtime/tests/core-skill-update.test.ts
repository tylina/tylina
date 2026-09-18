import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { sha256 } from '@tylina/agent-tools/crypto'
import type { CoreSkillCollectionRelease } from '@tylina/agent-tools/core-skill-collection'
import { createTylinaMcpSkillResourceReader } from '@tylina/agent-tools/node/skills'
import { createCoreSkillCollectionUpdateService } from '@tylina/node-runtime/core-skill-update'
import { createNodeCoreSkillCollectionRuntime } from '@tylina/node-runtime/core-skill-runtime'
import { resolveCoreSkillCollectionSelection } from '@tylina/node-runtime/core-skill-selection'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) =>
    rm(path, { recursive: true, force: true })
  ))
})

describe('Node core Skill collection updates', () => {
  test('installs a complete release atomically and selects it only on the next startup', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    const bytes = collectionArchive('0.15.1')
    const release = await releaseFor(bytes, '0.15.1')
    const loadRelease = vi.fn(async () => release)
    const loadArchive = vi.fn(async () => bytes)
    const service = createCoreSkillCollectionUpdateService({
      collectionsDirPath,
      current: { version: '0.15.0', minimumTylinaVersion: '0.15.0' },
      tylinaVersion: '0.15.0',
      loadRelease,
      loadArchive
    })

    await expect(Promise.all([service.check(), service.check()]))
      .resolves.toEqual([true, true])
    expect(loadRelease).toHaveBeenCalledTimes(1)
    expect(loadArchive).toHaveBeenCalledTimes(1)
    await expect(service.check()).resolves.toBe(false)
    expect(loadRelease).toHaveBeenCalledTimes(2)
    expect(loadArchive).toHaveBeenCalledTimes(1)
    expect(JSON.parse(await readFile(
      join(collectionsDirPath, 'active.json'),
      'utf8'
    ))).toEqual({
      schemaVersion: 1,
      version: '0.15.1'
    })

    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'updated',
      descriptor: { version: '0.15.1' }
    })
  })

  test('falls back to packaged content for incompatible or incomplete state', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    await mkdir(collectionsDirPath, { recursive: true })
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.16.0',
      minimumTylinaVersion: '0.16.0'
    }))

    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'packaged',
      descriptor: { version: '0.15.0' }
    })

    const updatedSkillsRoot = join(
      collectionsDirPath,
      'versions',
      '0.15.1',
      'skills'
    )
    await writeCollection(updatedSkillsRoot, '0.15.1')
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1'
    }))
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'updated',
      descriptor: { version: '0.15.1', minimumTylinaVersion: '0.15.0' }
    })
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1',
      minimumTylinaVersion: '0.15.0'
    }))
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'updated',
      descriptor: { version: '0.15.1', minimumTylinaVersion: '0.15.0' }
    })
    await rm(join(updatedSkillsRoot, 'typst-tables', 'SKILL.md'))
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'packaged',
      descriptor: { version: '0.15.0' }
    })
  })

  test('rejects an updated collection with a symlinked Skill directory', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    const updatedSkillsRoot = join(collectionsDirPath, 'versions', '0.15.1', 'skills')
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    await writeCollection(updatedSkillsRoot, '0.15.1')
    const originalDirectory = join(updatedSkillsRoot, 'typst-tables')
    const aliasedDirectory = join(updatedSkillsRoot, 'actual-typst-tables')
    await rename(originalDirectory, aliasedDirectory)
    await symlink(
      aliasedDirectory,
      originalDirectory,
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await mkdir(collectionsDirPath, { recursive: true })
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1'
    }))

    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'packaged',
      descriptor: { version: '0.15.0' }
    })
  })

  test('uses the selected catalog compatibility floor instead of legacy pointer metadata', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    const updatedSkillsRootPath = join(
      collectionsDirPath,
      'versions',
      '0.15.1',
      'skills'
    )
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    await writeCollection(updatedSkillsRootPath, '0.15.1', '0.15.1')
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1',
      minimumTylinaVersion: '0.15.0'
    }))

    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'packaged',
      descriptor: { version: '0.15.0' }
    })
  })

  test('does not mix packaged resources into a selected updated snapshot', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    const updatedSkillsRootPath = join(
      collectionsDirPath,
      'versions',
      '0.15.1',
      'skills'
    )
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    const packagedResourcePath = join(packagedSkillsRootPath, '_shared', 'example.typ')
    await mkdir(dirname(packagedResourcePath), { recursive: true })
    await writeFile(packagedResourcePath, '#let packaged = true')
    await writeCollection(updatedSkillsRootPath, '0.15.1')
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1'
    }))
    const selection = resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })
    const read = createTylinaMcpSkillResourceReader({
      skillsRootPath: selection.skillsRootPath
    })

    expect(selection.source).toBe('updated')
    await expect(read({ path: '_shared/example.typ' })).resolves.toMatchObject({
      available: false
    })
  })

  test('downloads the newest compatible release from a multi-version index', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    const bytes = collectionArchive('0.15.1')
    const compatible = await releaseFor(bytes, '0.15.1')
    const request = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://updates.test/latest.json') {
        return Response.json({
          schemaVersion: 1,
          channel: 'stable',
          releases: [
            await releaseFor(new Uint8Array([1]), '0.16.0', '0.16.0'),
            compatible
          ]
        })
      }
      if (url === compatible.archive.url) {
        return new Response(bytes, {
          headers: { 'content-length': String(bytes.byteLength) }
        })
      }
      return new Response(null, { status: 404 })
    }) as typeof fetch
    const runtime = createNodeCoreSkillCollectionRuntime({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      enabled: true,
      request,
      manifestUrl: 'https://updates.test/latest.json'
    })

    expect(runtime.selection.descriptor.version).toBe('0.15.0')
    await expect(runtime.checkForUpdate()).resolves.toBe(true)
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1]?.[0]).toBe(compatible.archive.url)
    expect(runtime.selection.descriptor.version).toBe('0.15.0')
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    }).descriptor.version).toBe('0.15.1')
    runtime.dispose()
  })

  test('keeps the active collection when verification fails and permits a later retry', async () => {
    const root = await temporaryRoot()
    const packagedSkillsRootPath = join(root, 'packaged', 'skills')
    const collectionsDirPath = join(root, 'profile', 'core-skills')
    const activeSkillsRootPath = join(collectionsDirPath, 'versions', '0.15.1', 'skills')
    await writeCollection(packagedSkillsRootPath, '0.15.0')
    await writeCollection(activeSkillsRootPath, '0.15.1')
    await writeFile(join(collectionsDirPath, 'active.json'), JSON.stringify({
      schemaVersion: 1,
      version: '0.15.1'
    }))
    const validBytes = collectionArchive('0.15.2')
    const corruptedBytes = validBytes.slice()
    corruptedBytes[corruptedBytes.length - 1] ^= 1
    const release = await releaseFor(validBytes, '0.15.2')
    let returnCorruptedArchive = true
    const service = createCoreSkillCollectionUpdateService({
      collectionsDirPath,
      current: { version: '0.15.1', minimumTylinaVersion: '0.15.0' },
      tylinaVersion: '0.15.0',
      loadRelease: async () => release,
      loadArchive: async () => returnCorruptedArchive ? corruptedBytes : validBytes
    })

    await expect(service.check()).rejects.toThrow(
      'archive does not match its release manifest'
    )
    expect(JSON.parse(await readFile(
      join(collectionsDirPath, 'active.json'),
      'utf8'
    ))).toEqual({ schemaVersion: 1, version: '0.15.1' })
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'updated',
      descriptor: { version: '0.15.1' }
    })

    returnCorruptedArchive = false
    await expect(service.check()).resolves.toBe(true)
    expect(resolveCoreSkillCollectionSelection({
      packagedSkillsRootPath,
      collectionsDirPath,
      tylinaVersion: '0.15.0',
      allowUpdatedCollection: true
    })).toMatchObject({
      source: 'updated',
      descriptor: { version: '0.15.2' }
    })
  })
})

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'tylina-core-skills-'))
  roots.push(root)
  return root
}

async function writeCollection(
  skillsRootPath: string,
  version: string,
  minimumTylinaVersion = '0.15.0'
): Promise<void> {
  const files = collectionFiles(version, minimumTylinaVersion)
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.startsWith('skills/')) continue
    const target = join(skillsRootPath, ...path.slice('skills/'.length).split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes)
  }
}

function collectionArchive(version: string): Uint8Array<ArrayBuffer> {
  return zipSync(collectionFiles(version), {
    level: 6,
    mtime: new Date(1980, 0, 1)
  }) as Uint8Array<ArrayBuffer>
}

function collectionFiles(
  version: string,
  minimumTylinaVersion = '0.15.0'
): Record<string, Uint8Array> {
  const skill = (name: string) => strToU8(
    `---\nname: ${name}\ndescription: Guidance for ${name}.\n---\n`
  )
  return {
    'skills/catalog.json': strToU8(JSON.stringify({
      version: 1,
      collection: { version, minimumTylinaVersion },
      skills: [
        { id: 'typst-authoring', dependencies: [], source: [] },
        { id: 'typst-tables', dependencies: ['typst-authoring'], source: [] }
      ],
      entrypoints: []
    })),
    'skills/typst-authoring/SKILL.md': skill('typst-authoring'),
    'skills/typst-authoring/agents/openai.yaml': strToU8('interface: {}\n'),
    'skills/typst-tables/SKILL.md': skill('typst-tables'),
    LICENSE: strToU8('MIT')
  }
}

async function releaseFor(
  bytes: Uint8Array<ArrayBuffer>,
  version: string,
  minimumTylinaVersion = '0.15.0'
): Promise<CoreSkillCollectionRelease> {
  return {
    version,
    minimumTylinaVersion,
    archive: {
      url: `https://github.com/tylina/tylina-skill/releases/download/v${version}/tylina-skill-${version}.zip`,
      bytes: bytes.byteLength,
      sha256: await sha256(bytes)
    }
  }
}
