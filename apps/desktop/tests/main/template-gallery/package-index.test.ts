import { describe, expect, test, vi } from 'vitest'

import {
  loadTypstPreviewTemplateCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '../../../src/main/template-gallery/package-index'

describe('Typst preview package index', () => {
  test('loads latest template packages from the official preview index', async () => {
    const fetchIndex = vi.fn(async () => new Response(JSON.stringify([
      {
        name: 'paper',
        version: '1.0.0',
        template: { path: 'template', entrypoint: 'main.typ' }
      },
      {
        name: 'paper',
        version: '1.2.0',
        description: 'Latest paper.',
        template: { path: 'template', entrypoint: 'main.typ' }
      },
      {
        name: 'library-only',
        version: '1.0.0'
      }
    ]), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    }))

    await expect(loadTypstPreviewTemplateCatalog(fetchIndex))
      .resolves.toEqual([
        expect.objectContaining({
          spec: '@preview/paper:1.2.0',
          name: 'paper',
          version: '1.2.0',
          description: 'Latest paper.'
        })
      ])
    expect(fetchIndex).toHaveBeenCalledWith(TYPST_PREVIEW_PACKAGE_INDEX_URL)
  })

  test('reports an explicit HTTP failure', async () => {
    const fetchIndex = vi.fn(async () => new Response('', { status: 503 }))

    await expect(loadTypstPreviewTemplateCatalog(fetchIndex))
      .rejects.toThrow('Failed to fetch Typst package index: 503')
  })
})
