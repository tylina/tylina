import { mkdtemp, readFile, readdir, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, test } from 'vitest'

import { createManagedSkillService } from '@tylina/agent-tools/managed-skills'
import type { ManagedSkillDescriptor } from '@tylina/editor-host/managed-skills'
import { createDesktopManagedSkillStorage } from '../../../src/main/workspace-agent/managed-skill-storage'

const WORKSPACE = '/workspace/research'
const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) =>
    rm(path, { recursive: true, force: true })
  ))
})

describe('desktop managed Skill storage', () => {
  test('survives service reloads and rejects an archive changed outside the registry transaction', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-managed-skills-'))
    temporaryDirectories.push(rootPath)
    const first = service(rootPath)
    const review = await first.prepareArchive({
      scope: 'workspace',
      workspaceRootPath: WORKSPACE,
      archiveFileName: 'lab-policy.zip',
      bytes: archive()
    })
    const installed = await first.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })

    const reloaded = service(rootPath)
    await expect(reloaded.list({ workspaceRootPath: WORKSPACE })).resolves.toEqual([
      expect.objectContaining({
        id: 'lab-policy',
        enabled: true,
        revision: installed.revision
      })
    ])
    await expect(reloaded.readResource(
      WORKSPACE,
      'workspace/lab-policy/SKILL.md'
    )).resolves.toEqual(strToU8(skillMarkdown()))

    const objectPath = join(rootPath, 'objects', `${installed.revision}.zip`)
    if (process.platform !== 'win32') {
      const registryMode = (await stat(join(rootPath, 'registry.json'))).mode & 0o777
      const objectBefore = await stat(objectPath)
      const objectMode = objectBefore.mode & 0o777
      expect(registryMode).toBe(0o600)
      expect(objectMode).toBe(0o600)
      await reloaded.setEnabled({
        scope: 'workspace',
        id: 'lab-policy',
        workspaceRootPath: WORKSPACE,
        revision: installed.revision,
        enabled: false
      })
      await reloaded.setEnabled({
        scope: 'workspace',
        id: 'lab-policy',
        workspaceRootPath: WORKSPACE,
        revision: installed.revision,
        enabled: true
      })
      expect((await stat(objectPath)).ino).toBe(objectBefore.ino)
    }
    await writeFile(objectPath, 'changed')
    await expect(service(rootPath).readResource(
      WORKSPACE,
      'workspace/lab-policy/SKILL.md'
    )).rejects.toThrow()
    await truncate(objectPath, 8 * 1024 * 1024 + 1)
    await expect(service(rootPath).readResource(
      WORKSPACE,
      'workspace/lab-policy/SKILL.md'
    )).rejects.toThrow('storage limits')

    await expect(reloaded.remove({
      scope: 'workspace',
      id: 'lab-policy',
      workspaceRootPath: WORKSPACE,
      revision: installed.revision
    })).resolves.toBeUndefined()
    await expect(reloaded.list({ workspaceRootPath: WORKSPACE })).resolves.toEqual([])
    await expect(stat(objectPath)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('does not serialize Skill resources into the descriptor registry', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-managed-skills-'))
    temporaryDirectories.push(rootPath)
    const current = service(rootPath)
    const review = await current.prepareArchive({
      scope: 'user',
      workspaceRootPath: WORKSPACE,
      archiveFileName: 'lab-policy.zip',
      bytes: archive()
    })
    await current.commitArchive({ reviewId: review.reviewId, trust: false })
    const registry = await readFile(join(rootPath, 'registry.json'), 'utf8')
    expect(registry).not.toContain('# Lab Policy')
    expect(registry).not.toContain('resource body')
    expect(registry).not.toContain('archiveFileName')
  })

  test('rejects a registry update that would make the next launch unreadable', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-managed-skills-'))
    temporaryDirectories.push(rootPath)
    const descriptors = largestRegistryWithinLimit()
    const registryText = serializeRegistry(descriptors)
    expect(Buffer.byteLength(registryText, 'utf8')).toBeLessThanOrEqual(4 * 1024 * 1024)
    await writeFile(join(rootPath, 'registry.json'), registryText)

    const current = service(rootPath)
    const workspaceRootPath = `/candidate/${'x'.repeat(8_000)}`
    const review = await current.prepareArchive({
      scope: 'workspace',
      workspaceRootPath,
      archiveFileName: 'lab-policy.zip',
      bytes: archive()
    })
    await expect(current.commitArchive({ reviewId: review.reviewId, trust: true }))
      .rejects.toThrow('registry exceeds its storage limits')
    await expect(readFile(join(rootPath, 'registry.json'), 'utf8')).resolves.toBe(registryText)
    await expect(readdir(join(rootPath, 'objects'))).resolves.toEqual([])
  })

})

function service(rootPath: string) {
  return createManagedSkillService({
    storage: createDesktopManagedSkillStorage(rootPath)
  })
}

function archive(): Uint8Array<ArrayBuffer> {
  return zipSync({
    'SKILL.md': strToU8(skillMarkdown()),
    'references/policy.md': strToU8('resource body')
  })
}

function skillMarkdown(): string {
  return '---\nname: lab-policy\ndescription: Apply reviewed laboratory writing conventions.\n---\n\n# Lab Policy\n'
}

function largestRegistryWithinLimit(): ManagedSkillDescriptor[] {
  let lower = 0
  let upper = 4_095
  while (lower < upper) {
    const middle = Math.ceil((lower + upper) / 2)
    if (Buffer.byteLength(serializeRegistry(storedDescriptors(middle)), 'utf8') <=
      4 * 1024 * 1024) {
      lower = middle
    } else {
      upper = middle - 1
    }
  }
  return storedDescriptors(lower)
}

function storedDescriptors(count: number): ManagedSkillDescriptor[] {
  return Array.from({ length: count }, (_, index) => ({
    scope: 'workspace' as const,
    id: `stored-${index}`,
    workspaceRootPath: `/workspace/${index}/${'x'.repeat(2_000)}`,
    description: 'Stored Skill.',
    revision: `revision-${index}`,
    trusted: false,
    enabled: false,
    fileCount: 1,
    totalBytes: 1
  }))
}

function serializeRegistry(skills: ManagedSkillDescriptor[]): string {
  return `${JSON.stringify({ version: 1, skills }, null, 2)}\n`
}
