import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  parseCoreSkillCollectionCatalog,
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
    if (!isCoreSkillCollectionCompatible(pointer, tylinaVersion) ||
      !isNewerCoreSkillCollection(pointer, packaged)) return fallback
    const skillsRootPath = join(
      collectionsDirPath,
      'versions',
      pointer.version,
      'skills'
    )
    const metadata = lstatSync(skillsRootPath)
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) return fallback
    const descriptor = readCollectionDescriptor(skillsRootPath)
    if (descriptor.version !== pointer.version ||
      descriptor.minimumTylinaVersion !== pointer.minimumTylinaVersion) {
      return fallback
    }
    return { descriptor, skillsRootPath, source: 'updated' }
  } catch {
    return fallback
  }
}

function readCollectionDescriptor(skillsRootPath: string): CoreSkillCollectionDescriptor {
  const catalog = parseCoreSkillCollectionCatalog(
    readFileSync(join(skillsRootPath, 'catalog.json'))
  )
  for (const skill of catalog.skills) {
    const entrypoint = lstatSync(join(skillsRootPath, skill.id, 'SKILL.md'))
    if (!entrypoint.isFile() || entrypoint.isSymbolicLink()) {
      throw new Error(`Core Skill collection is missing ${skill.id}`)
    }
  }
  return catalog.descriptor
}

function parseActivePointer(contents: string): CoreSkillCollectionDescriptor {
  const value: unknown = JSON.parse(contents)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid active core Skill collection')
  }
  const candidate = value as Record<string, unknown>
  if (candidate.schemaVersion !== 1 || typeof candidate.version !== 'string' ||
    typeof candidate.minimumTylinaVersion !== 'string') {
    throw new Error('Invalid active core Skill collection')
  }
  return {
    version: candidate.version,
    minimumTylinaVersion: candidate.minimumTylinaVersion
  }
}
