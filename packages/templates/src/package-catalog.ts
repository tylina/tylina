import {
  asFiniteNumber,
  asNullableString,
  asString,
  asStringArray,
  isRecord
} from './value-normalization'

export interface TypstPackageCatalogEntry {
  spec: string
  namespace: string
  name: string
  version: string
  entrypoint: string
  authors: string[]
  license: string
  description: string
  homepage: string | null
  repository: string | null
  keywords: string[]
  categories: string[]
  disciplines: string[]
  compiler: string | null
  updatedAt: number | null
  template: {
    path: string
    entrypoint: string
  } | null
}

export function createTypstPackageCatalog(rawIndex: unknown[]): TypstPackageCatalogEntry[] {
  const latestByName = new Map<string, TypstPackageCatalogEntry>()
  for (const value of rawIndex) {
    const entry = normalizeTypstPackage(value)
    if (!entry) continue
    const identity = `${entry.namespace}/${entry.name}`
    const current = latestByName.get(identity)
    if (!current || comparePackageVersion(entry.version, current.version) > 0) {
      latestByName.set(identity, entry)
    }
  }
  return [...latestByName.values()].sort((left, right) =>
    left.name.localeCompare(right.name, 'en'))
}

export function comparePackageVersion(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number(part))
  const rightParts = right.split('.').map((part) => Number(part))
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index]
    const rightPart = rightParts[index]
    if (Number.isFinite(leftPart) && Number.isFinite(rightPart)) {
      const difference = (leftPart ?? 0) - (rightPart ?? 0)
      if (difference !== 0) return difference
      continue
    }
    break
  }
  return left.localeCompare(right, 'en')
}

function normalizeTypstPackage(value: unknown): TypstPackageCatalogEntry | null {
  if (!isRecord(value)) return null
  const name = asString(value.name)
  const version = asString(value.version)
  const entrypoint = asString(value.entrypoint)
  if (!name || !version || !entrypoint) return null
  const namespace = asString(value.namespace) ?? 'preview'
  return {
    spec: `@${namespace}/${name}:${version}`,
    namespace,
    name,
    version,
    entrypoint,
    authors: asStringArray(value.authors),
    license: asString(value.license) ?? '',
    description: asString(value.description) ?? '',
    homepage: asNullableString(value.homepage),
    repository: asNullableString(value.repository),
    keywords: asStringArray(value.keywords),
    categories: asStringArray(value.categories),
    disciplines: asStringArray(value.disciplines),
    compiler: asNullableString(value.compiler),
    updatedAt: asFiniteNumber(value.updatedAt),
    template: normalizeTemplate(value.template)
  }
}

function normalizeTemplate(value: unknown): TypstPackageCatalogEntry['template'] {
  if (!isRecord(value)) return null
  const path = asString(value.path)
  const entrypoint = asString(value.entrypoint)
  return path && entrypoint ? { path, entrypoint } : null
}
