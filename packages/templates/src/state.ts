import {
  isTemplateCatalogSource,
  type TemplateCatalogPackage,
  type TemplateGalleryState,
  type TemplateRecentEntry
} from '@tylina/editor-host/template-gallery'
import {
  asArray,
  asFiniteNumber,
  asNullableString,
  asString,
  asStringArray,
  isRecord
} from '@tylina/templates/value-normalization'

export function normalizeTemplateGalleryState(
  value: string | TemplateGalleryState,
  fallbackUpdatedAt: number
): TemplateGalleryState {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value
  if (!isRecord(parsed) || parsed.version !== 1) {
    return createDefaultTemplateGalleryState(fallbackUpdatedAt)
  }

  return {
    version: 1,
    updatedAt: asFiniteNumber(parsed.updatedAt) ?? fallbackUpdatedAt,
    favoriteTemplateSpecs: asStringArray(parsed.favoriteTemplateSpecs).sort((left, right) =>
      left.localeCompare(right, 'en')
    ),
    favoriteTemplates: mergeTemplateRecents(
      asArray(parsed.favoriteTemplates)
        .map(normalizeTemplateRecentEntry)
        .filter((entry): entry is TemplateRecentEntry => Boolean(entry)),
      24
    ),
    recentTemplates: asArray(parsed.recentTemplates)
      .map(normalizeTemplateRecentEntry)
      .filter((entry): entry is TemplateRecentEntry => Boolean(entry))
      .sort(
        (left, right) =>
          right.updatedAt - left.updatedAt || left.name.localeCompare(right.name, 'en')
      )
      .slice(0, 8)
  }
}

export function createDefaultTemplateGalleryState(updatedAt: number): TemplateGalleryState {
  return {
    version: 1,
    updatedAt,
    favoriteTemplateSpecs: [],
    favoriteTemplates: [],
    recentTemplates: []
  }
}

export function createTemplateRecentEntry(
  template: TemplateCatalogPackage,
  updatedAt: number
): TemplateRecentEntry {
  return {
    source: template.source,
    spec: template.spec,
    name: template.name,
    version: template.version,
    description: template.description,
    categories: template.categories,
    thumbnailUrl: template.thumbnailUrl,
    updatedAt
  }
}

export function mergeTemplateRecents(
  entries: TemplateRecentEntry[],
  limit = 8
): TemplateRecentEntry[] {
  const bySpec = new Map<string, TemplateRecentEntry>()
  for (const entry of entries) {
    const existingEntry = bySpec.get(entry.spec)
    if (!existingEntry || existingEntry.updatedAt < entry.updatedAt) {
      bySpec.set(entry.spec, entry)
    }
  }

  return [...bySpec.values()]
    .sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.name.localeCompare(right.name, 'en')
    )
    .slice(0, limit)
}

function normalizeTemplateRecentEntry(value: unknown): TemplateRecentEntry | null {
  if (!isRecord(value)) {
    return null
  }
  const spec = asString(value.spec)
  const name = asString(value.name)
  const version = asString(value.version)
  if (!spec || !name || !version) {
    return null
  }
  return {
    source: isTemplateCatalogSource(value.source) ? value.source : 'typst-universe',
    spec,
    name,
    version,
    description: asString(value.description) ?? '',
    categories: asStringArray(value.categories),
    thumbnailUrl: asNullableString(value.thumbnailUrl),
    updatedAt: asFiniteNumber(value.updatedAt) ?? 0
  }
}
