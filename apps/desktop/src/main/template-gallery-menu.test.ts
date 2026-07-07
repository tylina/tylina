import { describe, expect, test, vi } from 'vitest'

import { createTemplateGallerySubmenu } from './template-gallery-menu'

describe('template gallery menu', () => {
  test('opens the gallery first, then lists recent templates after a separator', () => {
    const onOpenGallery = vi.fn()
    const onOpenRecentTemplate = vi.fn()
    const submenu = createTemplateGallerySubmenu({
      recentTemplates: [
        {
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
      onOpenRecentTemplate
    })

    expect(submenu.map((item) => item.label ?? item.type)).toEqual([
      'Open Template Gallery...',
      'separator',
      'resume 1.0.0'
    ])

    submenu[0].click?.({} as never, undefined as never, {} as never)
    submenu[2].click?.({} as never, undefined as never, {} as never)

    expect(onOpenGallery).toHaveBeenCalledOnce()
    expect(onOpenRecentTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/resume:1.0.0' })
    )
  })

  test('shows a disabled empty state when no template was opened recently', () => {
    const submenu = createTemplateGallerySubmenu({
      recentTemplates: [],
      onOpenGallery: vi.fn(),
      onOpenRecentTemplate: vi.fn()
    })

    expect(submenu.map((item) => item.label ?? item.type)).toEqual([
      'Open Template Gallery...',
      'separator',
      'No Recent Templates'
    ])
    expect(submenu[2].enabled).toBe(false)
  })
})
