import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import {
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  type CoreSkillCollectionDescriptor,
  type CoreSkillCollectionRelease
} from '@tylina/agent-tools/core-skill-collection'
import type {
  PreparedCoreSkillCollection
} from '@tylina/agent-tools/core-skill-archive'
import { writeAtomicTextFile } from './atomic-file'

export function createCoreSkillCollectionUpdateService({
  collectionsDirPath,
  current,
  tylinaVersion,
  loadRelease,
  loadArchive
}: {
  collectionsDirPath: string
  current: CoreSkillCollectionDescriptor
  tylinaVersion: string
  loadRelease(): Promise<CoreSkillCollectionRelease | null>
  loadArchive(release: CoreSkillCollectionRelease): Promise<Uint8Array<ArrayBuffer>>
}) {
  let installed = current
  let checking: Promise<boolean> | null = null
  return {
    check(): Promise<boolean> {
      return checking ??= (async () => {
        const release = await loadRelease()
        if (!release) return false
        if (!isCoreSkillCollectionCompatible(release, tylinaVersion) ||
          !isNewerCoreSkillCollection(release, installed)) return false
        const bytes = await loadArchive(release)
        const { prepareCoreSkillCollectionArchive } = await import(
          '@tylina/agent-tools/core-skill-archive'
        )
        const collection = await prepareCoreSkillCollectionArchive({ bytes, expected: release })
        if (!isCoreSkillCollectionCompatible(collection.descriptor, tylinaVersion)) {
          return false
        }
        await installCoreSkillCollection({
          collectionsDirPath,
          collection
        })
        installed = collection.descriptor
        return true
      })().finally(() => { checking = null })
    }
  }
}

async function installCoreSkillCollection({
  collectionsDirPath,
  collection
}: {
  collectionsDirPath: string
  collection: PreparedCoreSkillCollection
}): Promise<void> {
  const versionsDirPath = join(collectionsDirPath, 'versions')
  const targetDirPath = join(versionsDirPath, collection.descriptor.version)
  const stagingDirPath = join(
    versionsDirPath,
    `.installing-${collection.descriptor.version}-${randomUUID()}`
  )
  const replacedDirPath = join(
    versionsDirPath,
    `.replaced-${collection.descriptor.version}-${randomUUID()}`
  )
  await mkdir(stagingDirPath, { recursive: true })
  let replaced = false
  let activated = false
  try {
    for (const file of collection.files) {
      const path = join(stagingDirPath, ...file.path.split('/'))
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, file.bytes, { flag: 'wx' })
    }
    try {
      await rename(targetDirPath, replacedDirPath)
      replaced = true
    } catch (error) {
      if (!isNodeErrorCode(error, 'ENOENT')) throw error
    }
    await rename(stagingDirPath, targetDirPath)
    activated = true
    await writeAtomicTextFile(
      join(collectionsDirPath, 'active.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        version: collection.descriptor.version
      }, null, 2)}\n`
    )
    if (replaced) {
      await rm(replacedDirPath, { recursive: true, force: true })
        .catch(() => undefined)
    }
  } catch (error) {
    await rm(stagingDirPath, { recursive: true, force: true }).catch(() => undefined)
    if (activated) {
      await rm(targetDirPath, { recursive: true, force: true }).catch(() => undefined)
    }
    if (replaced) {
      await rename(replacedDirPath, targetDirPath).catch(() => undefined)
    }
    throw error
  }
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code)
}
