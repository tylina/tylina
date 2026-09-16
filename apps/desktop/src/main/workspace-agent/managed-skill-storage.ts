import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  createManagedSkillKey,
  type ManagedSkillDescriptor
} from '@tylina/editor-host/managed-skills'
import {
  assertManagedSkillInstallCapacity,
  managedSkillDescriptorsEqual,
  MAX_STORED_MANAGED_SKILLS,
  type ManagedSkillStorage,
  parseStoredManagedSkillDescriptor,
  type StoredManagedSkill,
  verifyStoredManagedSkill
} from '@tylina/agent-tools/managed-skills'

import {
  writeAtomicBufferFile,
  writeAtomicTextFile
} from '../workspace-persistence/atomic-file'

interface ManagedSkillRegistry {
  version: 1
  skills: ManagedSkillDescriptor[]
}

const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
const MAX_REGISTRY_BYTES = 4 * 1024 * 1024

/** Content is written before the atomic descriptor-registry switch. */
export function createDesktopManagedSkillStorage(rootPath: string): ManagedSkillStorage {
  const registryPath = join(rootPath, 'registry.json')
  const objectsPath = join(rootPath, 'objects')
  let mutationTail = Promise.resolve()
  const mutate = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationTail.then(operation)
    mutationTail = result.then(() => undefined, () => undefined)
    return result
  }

  const readRegistry = async (): Promise<ManagedSkillRegistry> => {
    const metadata = await stat(registryPath).catch((error) => {
      if (isNodeErrorCode(error, 'ENOENT')) return null
      throw error
    })
    if (metadata === null) return { version: 1, skills: [] }
    if (!metadata.isFile() || metadata.size < 1 || metadata.size > MAX_REGISTRY_BYTES) {
      throw new Error('The managed Skill registry exceeds its storage limits')
    }
    const text = await readFile(registryPath, 'utf8')
    if (Buffer.byteLength(text, 'utf8') > MAX_REGISTRY_BYTES) {
      throw new Error('The managed Skill registry exceeds its storage limits')
    }
    try {
      return parseRegistry(JSON.parse(text))
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error('The managed Skill registry is not valid JSON')
      }
      throw error
    }
  }

  const writeRegistry = async (registry: ManagedSkillRegistry): Promise<void> => {
    const text = `${JSON.stringify(registry, null, 2)}\n`
    if (Buffer.byteLength(text, 'utf8') > MAX_REGISTRY_BYTES) {
      throw new Error('The managed Skill registry exceeds its storage limits')
    }
    await writeAtomicTextFile(registryPath, text, 0o600)
  }

  return {
    async list(workspaceRootPath) {
      await mutationTail
      return (await readRegistry()).skills
        .map((skill) => structuredClone(skill))
        .filter((skill) =>
          skill.scope === 'user' || skill.workspaceRootPath === workspaceRootPath
        )
    },

    async get(identity) {
      await mutationTail
      const descriptor = (await readRegistry()).skills.find(
        (skill) => createManagedSkillKey(skill) === createManagedSkillKey(identity)
      )
      return descriptor ? structuredClone(descriptor) : null
    },

    async load(identity) {
      await mutationTail
      const descriptor = (await readRegistry()).skills.find(
        (skill) => createManagedSkillKey(skill) === createManagedSkillKey(identity)
      )
      if (!descriptor) return null
      const archivePath = objectPath(objectsPath, descriptor.revision)
      const metadata = await stat(archivePath)
      if (!metadata.isFile() || metadata.size < 1 || metadata.size > MAX_ARCHIVE_BYTES) {
        throw new Error('The managed Skill content object exceeds its storage limits')
      }
      const archiveBytes = new Uint8Array(await readFile(archivePath))
      return verifyStoredManagedSkill({ descriptor, archiveBytes })
    },

    put(skill: StoredManagedSkill, expected: ManagedSkillDescriptor | null) {
      return mutate(async () => {
        const descriptor = parseStoredManagedSkillDescriptor(skill.descriptor)
        const registry = await readRegistry()
        const index = registry.skills.findIndex(
          (installed) => createManagedSkillKey(installed) ===
            createManagedSkillKey(descriptor)
        )
        const previous = index < 0 ? null : registry.skills[index]!
        if (!managedSkillDescriptorsEqual(previous, expected)) {
          throw new Error('The installed Skill changed after this review; review it again')
        }
        if (previous === null) {
          assertManagedSkillInstallCapacity(registry.skills, descriptor)
        }
        const previousRevision = previous?.revision ?? null
        const wroteContent = previousRevision !== descriptor.revision
        if (wroteContent) {
          await writeAtomicBufferFile(
            objectPath(objectsPath, descriptor.revision),
            skill.archiveBytes,
            0o600
          )
        }
        if (index < 0) registry.skills.push(descriptor)
        else registry.skills[index] = descriptor
        try {
          await writeRegistry(registry)
        } catch (error) {
          if (wroteContent) {
            await removeObjectBestEffort(objectPath(objectsPath, descriptor.revision))
          }
          throw error
        }
        if (previousRevision && previousRevision !== descriptor.revision &&
          !registry.skills.some((item) => item.revision === previousRevision)) {
          await removeObjectBestEffort(objectPath(objectsPath, previousRevision))
        }
      })
    },

    update(descriptor, expected) {
      return mutate(async () => {
        const parsed = parseStoredManagedSkillDescriptor(descriptor)
        const registry = await readRegistry()
        const index = registry.skills.findIndex(
          (skill) => createManagedSkillKey(skill) === createManagedSkillKey(parsed)
        )
        if (index < 0) throw new Error('The managed Skill is no longer installed')
        if (!managedSkillDescriptorsEqual(registry.skills[index]!, expected)) {
          throw new Error('The managed Skill changed; review its current content before continuing')
        }
        registry.skills[index] = parsed
        await writeRegistry(registry)
      })
    },

    remove(request) {
      return mutate(async () => {
        const registry = await readRegistry()
        const key = createManagedSkillKey(request)
        const removed = registry.skills.find((skill) => createManagedSkillKey(skill) === key)
        if (!removed) throw new Error('The managed Skill is no longer installed')
        if (removed.revision !== request.revision) {
          throw new Error('The managed Skill changed; review its current content before continuing')
        }
        registry.skills = registry.skills.filter((skill) => createManagedSkillKey(skill) !== key)
        await writeRegistry(registry)
        if (!registry.skills.some((skill) => skill.revision === removed.revision)) {
          await removeObjectBestEffort(objectPath(objectsPath, removed.revision))
        }
      })
    }
  }
}

function parseRegistry(value: unknown): ManagedSkillRegistry {
  if (!value || typeof value !== 'object') throw invalidRegistry()
  const candidate = value as { version?: unknown; skills?: unknown }
  if (candidate.version !== 1 || !Array.isArray(candidate.skills) ||
    candidate.skills.length > MAX_STORED_MANAGED_SKILLS) {
    throw invalidRegistry()
  }
  const skills = candidate.skills.map((skill) => {
    try {
      return parseStoredManagedSkillDescriptor(skill)
    } catch {
      throw invalidRegistry()
    }
  })
  if (new Set(skills.map(createManagedSkillKey)).size !== skills.length) {
    throw invalidRegistry()
  }
  return { version: 1, skills }
}

function objectPath(rootPath: string, revision: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(revision)) {
    throw new Error('The managed Skill revision is invalid')
  }
  return join(rootPath, `${revision}.zip`)
}

async function removeObjectBestEffort(path: string): Promise<void> {
  await rm(path, { force: true }).catch(() => undefined)
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code)
}

function invalidRegistry(): Error {
  return new Error('The managed Skill registry is invalid')
}
