import { describe, expect, test, vi } from 'vitest'

import { createTemplateGallerySubmenu } from '../../../src/main/template-gallery/menu'

describe('template gallery menu', () => {
  test('opens the gallery first, then lists favorites before recent templates', () => {
    const onOpenGallery = vi.fn()
    const onOpenTemplate = vi.fn()
    const submenu = createTemplateGallerySubmenu({
      favoriteTemplates: [
        {
          source: 'typst-universe',
          spec: '@preview/thesis:2.0.0',
          name: 'thesis',
          version: '2.0.0',
          description: 'Thesis template',
          categories: ['thesis'],
          thumbnailUrl: null,
          updatedAt: 2
        }
      ],
      recentTemplates: [
        {
          source: 'typst-universe',
          spec: '@preview/resume:1.0.0',
          name: 'resume',
          version: '1.0.0',
          description: 'Resume template',
          categories: ['cv'],
          thumbnailUrl: null,
          updatedAt: 1
        }
      ],
      onOpenGallery,
      onOpenTemplate
    })

    expect(submenu.map((item) => item.label ?? item.type)).toEqual([
      'Open Template Gallery...',
      'separator',
      'thesis 2.0.0',
      'separator',
      'resume 1.0.0'
    ])

    submenu[0].click?.({} as never, undefined as never, {} as never)
    submenu[2].click?.({} as never, undefined as never, {} as never)
    submenu[4].click?.({} as never, undefined as never, {} as never)

    expect(onOpenGallery).toHaveBeenCalledOnce()
    expect(onOpenTemplate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ spec: '@preview/thesis:2.0.0' })
    )
    expect(onOpenTemplate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ spec: '@preview/resume:1.0.0' })
    )
  })

  test('shows a disabled empty state when no template was favorited or opened recently', () => {
    const submenu = createTemplateGallerySubmenu({
      favoriteTemplates: [],
      recentTemplates: [],
      onOpenGallery: vi.fn(),
      onOpenTemplate: vi.fn()
    })

    expect(submenu.map((item) => item.label ?? item.type)).toEqual([
      'Open Template Gallery...',
      'separator',
      'No Favorite or Recent Templates'
    ])
    expect(submenu[2].enabled).toBe(false)
  })

  test('limits large favorite and recent groups without mixing their order', () => {
    const submenu = createTemplateGallerySubmenu({
      favoriteTemplates: Array.from({ length: 20 }, (_value, index) => ({
        source: 'typst-universe' as const,
        spec: `@preview/favorite-${index}:1.0.0`,
        name: `favorite-${index}`,
        version: '1.0.0',
        description: '',
        categories: [],
        thumbnailUrl: null,
        updatedAt: 100 - index
      })),
      recentTemplates: Array.from({ length: 20 }, (_value, index) => ({
        source: 'typst-universe' as const,
        spec: `@preview/recent-${index}:1.0.0`,
        name: `recent-${index}`,
        version: '1.0.0',
        description: '',
        categories: [],
        thumbnailUrl: null,
        updatedAt: 100 - index
      })),
      onOpenGallery: vi.fn(),
      onOpenTemplate: vi.fn()
    })

    expect(submenu.map((item) => item.label ?? item.type)).toEqual([
      'Open Template Gallery...',
      'separator',
      ...Array.from({ length: 12 }, (_value, index) => `favorite-${index} 1.0.0`),
      'separator',
      ...Array.from({ length: 12 }, (_value, index) => `recent-${index} 1.0.0`)
    ])
  })
})
