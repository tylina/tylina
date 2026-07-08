import { describe, expect, test } from 'vitest'

import type { TemplateCatalogPackage, TemplateGalleryState } from '../../../../src/shared/template-gallery'
import {
  createTemplateFilterOptions,
  filterTemplateCatalog,
  selectTemplateForGallery
} from '../../../../src/renderer/src/templates/gallery/model'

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

describe('template gallery model', () => {
  test('filters templates by search, category, discipline, and favorite state', () => {
    const state = createState(['@preview/slides:0.2.0'])

    expect(
      filterTemplateCatalog({
        catalog: [paperTemplate, slideTemplate],
        state,
        search: 'deck',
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
  spec,
  name,
  description,
  categories,
  disciplines
}: {
  spec: string
  name: string
  description: string
  categories: string[]
  disciplines: string[]
}): TemplateCatalogPackage {
  return {
    spec,
    namespace: 'preview',
    name,
    version: spec.slice(spec.lastIndexOf(':') + 1),
    authors: ['OrangeX4'],
    license: 'MIT',
    description,
    repository: 'https://example.test',
    keywords: [],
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
