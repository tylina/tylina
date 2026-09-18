import semver from 'semver'

export interface CoreSkillCollectionDescriptor {
  version: string
  minimumTylinaVersion: string
}

export function isCoreSkillCollectionCompatible(
  descriptor: CoreSkillCollectionDescriptor,
  tylinaVersion: string
): boolean {
  return Boolean(
    semver.valid(descriptor.version) &&
    semver.valid(descriptor.minimumTylinaVersion) &&
    semver.valid(tylinaVersion) &&
    semver.gte(tylinaVersion, descriptor.minimumTylinaVersion)
  )
}

export function isNewerCoreSkillCollection(
  candidate: CoreSkillCollectionDescriptor,
  current: CoreSkillCollectionDescriptor
): boolean {
  return Boolean(semver.valid(candidate.version) && semver.valid(current.version) &&
    semver.gt(candidate.version, current.version))
}

export function parseCoreSkillCollectionCatalog(bytes: Uint8Array): {
  descriptor: CoreSkillCollectionDescriptor
  skills: Array<{ id: string; dependencies: string[] }>
} {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('Core Skill collection catalog is invalid')
  }
  if (!isRecord(value) || !Number.isSafeInteger(value.version) ||
    (value.version as number) < 1 || !isRecord(value.collection) ||
    !Array.isArray(value.skills) || value.skills.length < 1 || value.skills.length > 256 ||
    !Array.isArray(value.entrypoints)) {
    throw new Error('Core Skill collection catalog is invalid')
  }
  const descriptor = parseCoreSkillCollectionDescriptor(value.collection)
  const skills = value.skills.map((item) => {
    if (!isRecord(item) || !isSkillId(item.id) || !Array.isArray(item.dependencies) ||
      !item.dependencies.every(isSkillId)) {
      throw new Error('Core Skill collection catalog contains an invalid Skill')
    }
    return { id: item.id, dependencies: item.dependencies }
  })
  const ids = new Set(skills.map(({ id }) => id))
  if (ids.size !== skills.length || !ids.has('typst-authoring') ||
    skills.some(({ dependencies }) => dependencies.some((id) => !ids.has(id)))) {
    throw new Error('Core Skill collection catalog contains invalid dependencies')
  }
  for (const entrypoint of value.entrypoints) {
    if (!isRecord(entrypoint) || !isSkillId(entrypoint.id) ||
      typeof entrypoint.skill !== 'string' || !ids.has(entrypoint.skill)) {
      throw new Error('Core Skill collection catalog contains an invalid entrypoint')
    }
  }
  return {
    descriptor,
    skills
  }
}

export function parseCoreSkillCollectionDescriptor(
  value: unknown
): CoreSkillCollectionDescriptor {
  if (!isRecord(value)) {
    throw new Error('Core Skill collection compatibility metadata is invalid')
  }
  const version = parseCoreSkillCollectionVersion(value.version)
  const minimumTylinaVersion = normalizeStableVersion(value.minimumTylinaVersion)
  if (!minimumTylinaVersion) {
    throw new Error('Core Skill collection compatibility metadata is invalid')
  }
  return { version, minimumTylinaVersion }
}

export function parseCoreSkillCollectionVersion(value: unknown): string {
  const version = normalizeCollectionVersion(value)
  if (!version) {
    throw new Error('Core Skill collection version is invalid')
  }
  return version
}

function normalizeStableVersion(value: unknown): string | null {
  if (typeof value !== 'string' || semver.valid(value) !== value ||
    semver.prerelease(value) !== null) return null
  return value
}

function normalizeCollectionVersion(value: unknown): string | null {
  return typeof value === 'string' && semver.valid(value) === value ? value : null
}

function isSkillId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value) && value.length <= 64
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
