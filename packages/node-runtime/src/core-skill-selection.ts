import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  parseCoreSkillCollectionCatalog,
  parseCoreSkillCollectionVersion,
  type CoreSkillCollectionDescriptor
} from '@tylina/agent-tools/core-skill-collection'

export interface CoreSkillCollectionSelection {
  descriptor: CoreSkillCollectionDescriptor
  skillsRootPath: string
  source: 'packaged' | 'updated'
}

export function resolveCoreSkillCollectionSelection({
  packagedSkillsRootPath,
  collectionsDirPath,
  tylinaVersion,
  allowUpdatedCollection
}: {
  packagedSkillsRootPath: string
  collectionsDirPath: string
  tylinaVersion: string
  allowUpdatedCollection: boolean
}): CoreSkillCollectionSelection {
  const packaged = readCollectionDescriptor(packagedSkillsRootPath)
  const fallback: CoreSkillCollectionSelection = {
    descriptor: packaged,
    skillsRootPath: packagedSkillsRootPath,
    source: 'packaged'
  }
  if (!allowUpdatedCollection) return fallback
  try {
    const pointer = parseActivePointer(
      readFileSync(join(collectionsDirPath, 'active.json'), 'utf8')
    )
    const versionsDirPath = join(collectionsDirPath, 'versions')
    const versionDirPath = join(versionsDirPath, pointer.version)
    const skillsRootPath = join(
      versionDirPath,
      'skills'
    )
    if (!isRegularDirectory(versionsDirPath) ||
      !isRegularDirectory(versionDirPath) ||
      !isRegularDirectory(skillsRootPath)) return fallback
    const descriptor = readCollectionDescriptor(skillsRootPath)
    if (descriptor.version !== pointer.version ||
      !isCoreSkillCollectionCompatible(descriptor, tylinaVersion) ||
      !isNewerCoreSkillCollection(descriptor, packaged)) {
      return fallback
    }
    return { descriptor, skillsRootPath, source: 'updated' }
  } catch {
    return fallback
  }
}

function readCollectionDescriptor(skillsRootPath: string): CoreSkillCollectionDescriptor {
  const catalogPath = join(skillsRootPath, 'catalog.json')
  if (!isRegularFile(catalogPath)) {
    throw new Error('Core Skill collection catalog is unavailable')
  }
  const catalog = parseCoreSkillCollectionCatalog(
    readFileSync(catalogPath)
  )
  for (const skill of catalog.skills) {
    const skillDirectory = join(skillsRootPath, skill.id)
    if (!isRegularDirectory(skillDirectory)) {
      throw new Error(`Core Skill collection is missing ${skill.id}`)
    }
    const entrypoint = lstatSync(join(skillsRootPath, skill.id, 'SKILL.md'))
    if (!entrypoint.isFile() || entrypoint.isSymbolicLink()) {
      throw new Error(`Core Skill collection is missing ${skill.id}`)
    }
  }
  return catalog.descriptor
}

function parseActivePointer(contents: string): { version: string } {
  const value: unknown = JSON.parse(contents)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid active core Skill collection')
  }
  const candidate = value as Record<string, unknown>
  if (candidate.schemaVersion !== 1) {
    throw new Error('Invalid active core Skill collection')
  }
  return { version: parseCoreSkillCollectionVersion(candidate.version) }
}

function isRegularDirectory(path: string): boolean {
  const metadata = lstatSync(path)
  return metadata.isDirectory() && !metadata.isSymbolicLink()
}

function isRegularFile(path: string): boolean {
  const metadata = lstatSync(path)
  return metadata.isFile() && !metadata.isSymbolicLink()
}
