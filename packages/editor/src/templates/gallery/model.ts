import type {
  TemplateCatalogPackage,
  TemplateCatalogSource,
  TemplateGalleryState
} from '@tylina/editor-host/template-gallery'

export type TemplateCatalogSourceFilter = TemplateCatalogSource | 'all'

export interface TemplateCatalogFilterInput {
  catalog: TemplateCatalogPackage[]
  state: TemplateGalleryState
  search: string
  source: TemplateCatalogSourceFilter
  category: string
  discipline: string
  favoritesOnly: boolean
}

export function filterTemplateCatalog({
  catalog,
  state,
  search,
  source,
  category,
  discipline,
  favoritesOnly
}: TemplateCatalogFilterInput): TemplateCatalogPackage[] {
  const favoriteSpecs = new Set(state.favoriteTemplateSpecs)
  const normalizedSearch = search.trim().toLowerCase()

  return catalog.filter((template) => {
    if (source !== 'all' && template.source !== source) {
      return false
    }
    if (favoritesOnly && !favoriteSpecs.has(template.spec)) {
      return false
    }
    if (category !== 'all' && !template.categories.includes(category)) {
      return false
    }
    if (discipline !== 'all' && !template.disciplines.includes(discipline)) {
      return false
    }
    if (!normalizedSearch) {
      return true
    }

    return createTemplateSearchText(template).includes(normalizedSearch)
  })
}

export function createTemplateFilterOptions(catalog: TemplateCatalogPackage[]): {
  categories: string[]
  disciplines: string[]
} {
  return {
    categories: createOptionList(catalog.flatMap((template) => template.categories)),
    disciplines: createOptionList(catalog.flatMap((template) => template.disciplines))
  }
}

export function selectTemplateForGallery({
  catalog,
  filteredCatalog,
  requestedSpec,
  currentSpec
}: {
  catalog: TemplateCatalogPackage[]
  filteredCatalog: TemplateCatalogPackage[]
  requestedSpec: string | null
  currentSpec: string | null
}): TemplateCatalogPackage | null {
  const requestedTemplate = requestedSpec
    ? catalog.find((template) => template.spec === requestedSpec)
    : null
  if (requestedTemplate) {
    return requestedTemplate
  }

  const currentTemplate = currentSpec
    ? filteredCatalog.find((template) => template.spec === currentSpec)
    : null
  return currentTemplate ?? filteredCatalog[0] ?? catalog[0] ?? null
}

function createTemplateSearchText(template: TemplateCatalogPackage): string {
  return [
    template.name,
    template.description,
    template.repository,
    ...template.authors,
    ...template.keywords,
    ...template.categories,
    ...template.disciplines
  ]
    .join(' ')
    .toLowerCase()
}

function createOptionList(values: string[]): string[] {
  return [
    'all',
    ...Array.from(new Set(values.filter(Boolean))).sort((left, right) =>
      left.localeCompare(right, 'en')
    )
  ]
}
