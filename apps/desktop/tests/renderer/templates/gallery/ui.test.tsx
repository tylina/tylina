// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  TemplateCatalogPackage,
  TemplateGalleryApi,
  TemplateGalleryState
} from '../../../../src/shared/template-gallery'
import { TemplateGalleryModal } from '../../../../src/renderer/src/templates/gallery/ui'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('TemplateGalleryModal', () => {
  test('loads templates, filters them, toggles favorites, and initializes the selected template', async () => {
    const paper = createTemplate({ spec: '@preview/paper:1.0.0', name: 'paper' })
    const slides = createTemplate({
      spec: '@preview/slides:0.2.0',
      name: 'slides',
      categories: ['presentation'],
      description: 'Presentation deck'
    })
    const api = createApi([paper, slides], createState([]))
    const onOpenResult = vi.fn()
    const onClose = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <TemplateGalleryModal
          api={api}
          initialSelectedSpec="@preview/slides:0.2.0"
          isOpen
          onClose={onClose}
          onOpenResult={onOpenResult}
        />
      )
    })

    expect(api.loadCatalog).toHaveBeenCalledTimes(1)
    expect(screenText(container)).toContain('Templates')
    expect(screenText(container)).toContain('slides')
    expect(screenText(container)).toContain('Presentation deck')
    expect(screenText(container)).toContain('Open as Draft')
    expect(screenText(container)).toContain('Open with Folder')

    await act(async () => {
      input(container, '[data-template-search]', 'paper')
    })
    expect(screenText(container)).toContain('paper')
    expect(screenText(container)).not.toContain('slides')

    await act(async () => {
      click(container, '[data-template-card-favorite="@preview/paper:1.0.0"]')
    })
    expect(api.setFavorite).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/paper:1.0.0' }),
      true
    )
    expect(
      container.querySelector('.templateGalleryCardStar.isFavorite')?.getAttribute('fill')
    ).toBe('currentColor')
    expect(screenText(container)).toContain('paper')

    await act(async () => {
      click(container, '[data-template-action="draft"]')
    })
    expect(api.initializeAsDraft).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/paper:1.0.0' })
    )
    expect(onOpenResult).toHaveBeenCalledWith({ workspace: 'draft-result' })
    expect(onClose).toHaveBeenCalled()
  })

  test('can initialize a template into a chosen folder without closing when folder selection is cancelled', async () => {
    const paper = createTemplate({ spec: '@preview/paper:1.0.0', name: 'paper' })
    const api = createApi([paper], createState([]))
    vi.mocked(api.initializeInFolder).mockResolvedValueOnce(null)
    const onOpenResult = vi.fn()
    const onClose = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <TemplateGalleryModal
          api={api}
          initialSelectedSpec={null}
          isOpen
          onClose={onClose}
          onOpenResult={onOpenResult}
        />
      )
    })

    await act(async () => {
      click(container, '[data-template-action="folder"]')
    })

    expect(api.initializeInFolder).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/paper:1.0.0' })
    )
    expect(onOpenResult).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})

function createTemplate({
  spec,
  name,
  categories = ['paper'],
  description = 'Academic paper template'
}: {
  spec: string
  name: string
  categories?: string[]
  description?: string
}): TemplateCatalogPackage {
  return {
    spec,
    namespace: 'preview',
    name,
    version: spec.slice(spec.lastIndexOf(':') + 1),
    authors: ['Ada'],
    license: 'MIT',
    description,
    repository: 'https://example.test',
    keywords: [],
    categories,
    disciplines: [],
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

function createApi(
  catalog: TemplateCatalogPackage[],
  state: TemplateGalleryState
): TemplateGalleryApi {
  return {
    loadCatalog: vi.fn(async () => catalog),
    loadState: vi.fn(async () => state),
    setFavorite: vi.fn(async (_template, isFavorite) => ({
      ...state,
      favoriteTemplateSpecs: isFavorite ? [catalog[0].spec] : [],
      favoriteTemplates: []
    })),
    initializeAsDraft: vi.fn(async () => ({ workspace: 'draft-result' }) as never),
    initializeInFolder: vi.fn(async () => ({ workspace: 'folder-result' }) as never),
    onShowBrowser: vi.fn(() => () => undefined)
  }
}

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector(selector)
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing element: ${selector}`)
  }
  element.click()
}

function input(container: HTMLElement, selector: string, value: string): void {
  const element = container.querySelector(selector)
  if (!(element instanceof HTMLInputElement)) {
    throw new Error(`Missing input: ${selector}`)
  }
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

function screenText(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
}
