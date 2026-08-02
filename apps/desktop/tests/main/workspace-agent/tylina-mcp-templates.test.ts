import { describe, expect, test, vi } from 'vitest'

import type { TemplateCatalogPackage } from '../../../src/shared/template-gallery'
import {
  createCachedTemplateCatalogLoader,
  listTylinaMcpTemplates
} from '../../../src/main/workspace-agent/tylina-mcp-templates'

function createTemplate(
  name: string,
  overrides: Partial<TemplateCatalogPackage> = {}
): TemplateCatalogPackage {
  return {
    source: 'typst-universe',
    spec: `@preview/${name}:1.0.0`,
    namespace: 'preview',
    name,
    version: '1.0.0',
    authors: ['Ada'],
    license: 'MIT',
    description: `${name} template`,
    repository: `https://example.test/${name}`,
    keywords: [],
    categories: [],
    disciplines: [],
    updatedAt: 1,
    template: {
      path: 'template',
      entrypoint: 'main.typ'
    },
    thumbnailUrl:
      `https://packages.typst.org/preview/thumbnails/${name}-1.0.0-small.webp`,
    ...overrides
  }
}

describe('Tylina MCP templates', () => {
  test('filters official template metadata and returns a bounded page', async () => {
    const result = await listTylinaMcpTemplates({
      loadCatalog: async () => [
        createTemplate('clean-paper', {
          authors: ['Ada Lovelace'],
          description: 'A clean research paper.',
          keywords: ['research'],
          categories: ['paper'],
          disciplines: ['computer-science']
        }),
        createTemplate('lab-report', {
          authors: ['Ada Research Group'],
          description: 'A reproducible lab report.',
          categories: ['report'],
          disciplines: ['computer-science']
        }),
        createTemplate('lecture-slides', {
          description: 'Lecture deck.',
          categories: ['presentation'],
          disciplines: ['education']
        })
      ],
      request: {
        query: 'ADA',
        discipline: 'computer-science',
        offset: 0,
        limit: 1
      }
    })

    expect(result).toEqual({
      available: true,
      source: 'typst-universe-preview',
      sourceUrl: 'https://packages.typst.org/preview/index.json',
      catalogCount: 3,
      matchedCount: 2,
      offset: 0,
      limit: 1,
      returnedCount: 1,
      nextOffset: 1,
      templates: [
        expect.objectContaining({
          spec: '@preview/clean-paper:1.0.0',
          name: 'clean-paper',
          description: 'A clean research paper.',
          categories: ['paper'],
          disciplines: ['computer-science'],
          template: {
            path: 'template',
            entrypoint: 'main.typ'
          }
        })
      ]
    })
  })

  test('bounds untrusted package metadata and reports truncation', async () => {
    const result = await listTylinaMcpTemplates({
      loadCatalog: async () => [
        createTemplate('oversized', {
          description: 'd'.repeat(2_000),
          authors: Array.from({ length: 40 }, (_, index) =>
            `author-${index}-${'a'.repeat(400)}`
          ),
          keywords: Array.from({ length: 80 }, (_, index) => `keyword-${index}`),
          template: {
            path: `template/${'p'.repeat(5_000)}`,
            entrypoint: `${'e'.repeat(5_000)}.typ`
          }
        })
      ],
      request: {
        offset: 0,
        limit: 20
      }
    })

    expect(result.available).toBe(true)
    if (!result.available) return
    expect(result.templates[0]).toMatchObject({
      metadataTruncated: true
    })
    expect(result.templates[0]?.description.length).toBeLessThanOrEqual(512)
    expect(result.templates[0]?.authors).toHaveLength(16)
    expect(result.templates[0]?.authors[0]?.length).toBeLessThanOrEqual(256)
    expect(result.templates[0]?.keywords).toHaveLength(32)
    expect(result.templates[0]?.template.path.length).toBeLessThanOrEqual(1_024)
    expect(result.templates[0]?.template.entrypoint.length).toBeLessThanOrEqual(1_024)
  })

  test('returns an explicit bounded unavailable result when the catalog cannot load', async () => {
    const result = await listTylinaMcpTemplates({
      loadCatalog: async () => {
        throw new Error(`network failed ${'x'.repeat(20_000)}`)
      },
      request: {
        offset: 0,
        limit: 20
      }
    })

    expect(result).toMatchObject({
      available: false,
      source: 'typst-universe-preview',
      sourceUrl: 'https://packages.typst.org/preview/index.json'
    })
    expect(result.available).toBe(false)
    if (result.available) return
    expect(result.error.length).toBeLessThanOrEqual(2_048)
  })

  test('coalesces concurrent loads and reuses one catalog snapshot until expiry', async () => {
    let now = 100
    const loadCatalog = vi.fn(async () => [createTemplate('paper')])
    const cached = createCachedTemplateCatalogLoader({
      loadCatalog,
      now: () => now,
      ttlMs: 1_000
    })

    const [first, second] = await Promise.all([cached(), cached()])
    expect(first).toBe(second)
    await cached()
    expect(loadCatalog).toHaveBeenCalledOnce()

    now = 1_101
    await cached()
    expect(loadCatalog).toHaveBeenCalledTimes(2)
  })
})
