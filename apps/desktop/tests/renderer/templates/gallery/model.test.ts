import { describe, expect, test } from 'vitest'

import type { TemplateCatalogPackage, TemplateGalleryState } from '@tylina/editor-host/template-gallery'
import {
  createTemplateFilterOptions,
  filterTemplateCatalog,
  selectTemplateForGallery
} from '../../../../../../packages/editor/src/templates/gallery/model'

const paperTemplate = createTemplate({
  spec: '@preview/paper:1.0.0',
  name: 'paper',
  description: 'Academic paper template',
  categories: ['paper'],
  disciplines: ['computer-science']
})
const slideTemplate = createTemplate({
  spec: '@preview/slides:0.2.0',
  name: 'slides',
  description: 'Presentation deck',
  categories: ['presentation'],
  disciplines: ['design']
})
const bundledSlideTemplate = createTemplate({
  source: 'tylina-slides',
  spec: 'tylina:slides/rich/aurora-prism@4.0',
  name: 'Aurora Prism',
  description: 'Built-in presentation theme',
  categories: ['presentation', 'rich'],
  disciplines: []
})
const posterScenarioTemplate = createTemplate({
  source: 'tylina-scenarios',
  spec: 'tylina:scenario/poster/example@1709e90',
  name: 'Example Poster',
  description: 'Research poster',
  keywords: ['a0', 'landscape'],
  categories: ['poster'],
  disciplines: ['academic']
})

describe('template gallery model', () => {
  test('an empty search result does not silently select an unrelated template', () => {
    expect(selectTemplateForGallery({ catalog: [paperTemplate], filteredCatalog: [],
      currentSpec: paperTemplate.spec, requestedSpec: null })).toBeNull()
  })

  test('filters templates by search, category, discipline, and favorite state', () => {
    const state = createState(['@preview/slides:0.2.0'])

    expect(
      filterTemplateCatalog({
        catalog: [paperTemplate, slideTemplate],
        state,
        search: 'deck',
        source: 'all',
        category: 'all',
        discipline: 'all',
        favoritesOnly: false
      }).map((template) => template.spec)
    ).toEqual(['@preview/slides:0.2.0'])

    expect(
      filterTemplateCatalog({
        catalog: [paperTemplate, slideTemplate],
        state,
        search: '',
        source: 'all',
        category: 'presentation',
        discipline: 'design',
        favoritesOnly: true
      }).map((template) => template.spec)
    ).toEqual(['@preview/slides:0.2.0'])
  })

  test('creates stable category and discipline option lists from the real catalog', () => {
    expect(createTemplateFilterOptions([paperTemplate, slideTemplate])).toEqual({
      categories: ['all', 'paper', 'presentation'],
      disciplines: ['all', 'computer-science', 'design']
    })
  })

  test('filters the dedicated Tylina Slides collection independently from categories', () => {
    expect(filterTemplateCatalog({
      catalog: [paperTemplate, slideTemplate, bundledSlideTemplate],
      state: createState([]),
      search: '',
      source: 'tylina-slides',
      category: 'all',
      discipline: 'all',
      favoritesOnly: false
    })).toEqual([bundledSlideTemplate])
  })

  test('searches scenario attributes without exposing them as categories', () => {
    expect(createTemplateFilterOptions([posterScenarioTemplate]).categories).toEqual([
      'all',
      'poster'
    ])
    expect(filterTemplateCatalog({
      catalog: [posterScenarioTemplate],
      state: createState([]),
      search: 'a0',
      source: 'tylina-scenarios',
      category: 'poster',
      discipline: 'all',
      favoritesOnly: false
    })).toEqual([posterScenarioTemplate])
  })

  test('selects a menu-requested template when present and falls back to filtered results', () => {
    expect(
      selectTemplateForGallery({
        catalog: [paperTemplate, slideTemplate],
        filteredCatalog: [paperTemplate],
        requestedSpec: '@preview/slides:0.2.0',
        currentSpec: null
      })?.spec
    ).toBe('@preview/slides:0.2.0')

    expect(
      selectTemplateForGallery({
        catalog: [paperTemplate, slideTemplate],
        filteredCatalog: [paperTemplate],
        requestedSpec: '@preview/missing:1.0.0',
        currentSpec: null
      })?.spec
    ).toBe('@preview/paper:1.0.0')
  })
})

function createTemplate({
  source = 'typst-universe',
  spec,
  name,
  description,
  keywords = [],
  categories,
  disciplines
}: {
  source?: TemplateCatalogPackage['source']
  spec: string
  name: string
  description: string
  keywords?: string[]
  categories: string[]
  disciplines: string[]
}): TemplateCatalogPackage {
  return {
    source,
    spec,
    namespace: 'preview',
    name,
    version: spec.slice(spec.lastIndexOf(':') + 1),
    authors: ['OrangeX4'],
    license: 'MIT',
    description,
    repository: 'https://example.test',
    keywords,
    categories,
    disciplines,
    updatedAt: null,
    template: { path: 'template', entrypoint: 'main.typ' },
    thumbnailUrl: null
  }
}

function createState(favoriteTemplateSpecs: string[]): TemplateGalleryState {
  return {
    version: 1,
    updatedAt: 1,
    favoriteTemplateSpecs,
    favoriteTemplates: [],
    recentTemplates: []
  }
}
