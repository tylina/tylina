import { describe, expect, test, vi } from 'vitest'

import {
  loadTypstPreviewTemplateCatalog,
  loadTypstPreviewPackageCatalog,
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '@tylina/templates/node/package-index'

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

  test('keeps current non-template packages in the searchable package catalog', async () => {
    const fetchIndex = vi.fn(async () => new Response(JSON.stringify([
      {
        name: 'scoryst',
        version: '0.1.0',
        entrypoint: 'scoryst.typ',
        description: 'Old music package.'
      },
      {
        name: 'scoryst',
        version: '0.2.0',
        entrypoint: 'scoryst.typ',
        description: 'Music engraving.',
        disciplines: ['music'],
        compiler: '0.14.2'
      },
      {
        name: 'template-only-metadata',
        version: '1.0.0',
        entrypoint: 'lib.typ',
        template: { path: 'template', entrypoint: 'main.typ' }
      }
    ]), { status: 200 }))

    await expect(loadTypstPreviewPackageCatalog(fetchIndex)).resolves.toEqual([
      expect.objectContaining({
        name: 'scoryst',
        version: '0.2.0',
        disciplines: ['music'],
        template: null
      }),
      expect.objectContaining({
        name: 'template-only-metadata',
        template: { path: 'template', entrypoint: 'main.typ' }
      })
    ])
  })
})
