export const TYPST_PREVIEW_PACKAGE_INDEX_URL = 'https://packages.typst.org/preview/index.json'

import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import {
  isTemplateCatalogSource,
  type TemplateCatalogSource
} from '@tylina/editor-host/template-gallery'
import {
  asFiniteNumber,
  asNullableString,
  asString,
  asStringArray,
  isRecord
} from '@tylina/templates/value-normalization'

export interface TemplateCatalogSnapshot {
  templates: TemplateCatalogPackage[]
  unavailableSources: TemplateCatalogSource[]
}

interface RawTemplateIndexEntry {
  namespace?: unknown
  name?: unknown
  version?: unknown
  authors?: unknown
  license?: unknown
  description?: unknown
  repository?: unknown
  keywords?: unknown
  categories?: unknown
  disciplines?: unknown
  updatedAt?: unknown
  template?: unknown
}

interface RawTemplateInfo {
  path?: unknown
  entrypoint?: unknown
  thumbnail?: unknown
}

export function createTemplateCatalog(rawIndex: unknown[]): TemplateCatalogPackage[] {
  const latestByName = new Map<string, TemplateCatalogPackage>()
  for (const rawEntry of rawIndex) {
    const entry = normalizeTemplateCatalogPackageFromIndex(rawEntry)
    if (!entry) {
      continue
    }

    const existingEntry = latestByName.get(entry.name)
    if (!existingEntry || compareVersion(entry.version, existingEntry.version) > 0) {
      latestByName.set(entry.name, entry)
    }
  }

  return [...latestByName.values()].sort((left, right) => left.name.localeCompare(right.name, 'en'))
}

export function normalizeTemplateCatalogPackage(value: unknown): TemplateCatalogPackage {
  if (!isRecord(value)) {
    throw new Error('Invalid template package')
  }
  const template = normalizeTemplateInfo(value.template)
  const spec = asString(value.spec)
  const namespace = asString(value.namespace) ?? 'preview'
  const name = asString(value.name)
  const version = asString(value.version)
  if (!spec || !name || !version || !template) {
    throw new Error('Invalid template package')
  }

  return {
    source: normalizeTemplateCatalogSource(value.source),
    spec,
    namespace,
    name,
    version,
    authors: asStringArray(value.authors),
    license: asString(value.license) ?? '',
    description: asString(value.description) ?? '',
    repository: asString(value.repository) ?? '',
    keywords: asStringArray(value.keywords),
    categories: asStringArray(value.categories),
    disciplines: asStringArray(value.disciplines),
    updatedAt: asFiniteNumber(value.updatedAt),
    template,
    thumbnailUrl: asNullableString(value.thumbnailUrl)
  }
}

function normalizeTemplateCatalogPackageFromIndex(
  value: unknown
): TemplateCatalogPackage | null {
  if (!isRecord(value)) {
    return null
  }
  const raw = value as RawTemplateIndexEntry
  const name = asString(raw.name)
  const version = asString(raw.version)
  const template = normalizeTemplateInfo(raw.template)
  if (!name || !version || !template) {
    return null
  }
  const namespace = asString(raw.namespace) ?? 'preview'

  return {
    source: 'typst-universe',
    spec: `@${namespace}/${name}:${version}`,
    namespace,
    name,
    version,
    authors: asStringArray(raw.authors),
    license: asString(raw.license) ?? '',
    description: asString(raw.description) ?? '',
    repository: asString(raw.repository) ?? '',
    keywords: asStringArray(raw.keywords),
    categories: asStringArray(raw.categories),
    disciplines: asStringArray(raw.disciplines),
    updatedAt: asFiniteNumber(raw.updatedAt),
    template,
    thumbnailUrl: `https://packages.typst.org/${namespace}/thumbnails/${name}-${version}-small.webp`
  }
}

function normalizeTemplateCatalogSource(value: unknown): TemplateCatalogSource {
  return isTemplateCatalogSource(value) ? value : 'typst-universe'
}

function normalizeTemplateInfo(value: unknown): TemplateCatalogPackage['template'] | null {
  if (!isRecord(value)) {
    return null
  }
  const raw = value as RawTemplateInfo
  const path = asString(raw.path)
  const entrypoint = asString(raw.entrypoint)
  if (!path || !entrypoint) {
    return null
  }
  return {
    path,
    entrypoint,
    thumbnail: asNullableString(raw.thumbnail)
  }
}

function compareVersion(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number(part))
  const rightParts = right.split('.').map((part) => Number(part))
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference !== 0) {
      return difference
    }
  }
  return left.localeCompare(right, 'en')
}
