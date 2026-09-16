import { describe, expect, test, vi } from 'vitest'
import {
  createTylinaMcpOpenImageToolMethods
} from '../src/open-image-tools'

const IMAGE_ID = '93d7039b-2a78-41d0-b122-423e428e91ce'
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0, 0, 0, 0
])
function image(overrides: Record<string, unknown> = {}) {
  return {
    id: IMAGE_ID,
    title: 'A useful diagram',
    creator: 'Ada Example',
    creator_url: 'https://example.test/creator',
    foreign_landing_url: 'https://example.test/work',
    url: 'http://169.254.169.254/latest/meta-data/',
    license: 'cc0',
    license_version: '1.0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    provider: 'wikimedia',
    source: 'wikimedia',
    category: 'illustration',
    filetype: 'png',
    width: 1200,
    height: 800,
    mature: false,
    attribution: '“A useful diagram” by Ada Example is marked CC0 1.0.',
    thumbnail: 'https://untrusted.example/changed-thumbnail.png',
    ...overrides
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('open image tools', () => {
  test('searches a fixed Openverse endpoint with an explicit reusable-license policy', async () => {
    const request = vi.fn(async () => json({
      result_count: 1,
      page_count: 1,
      page_size: 3,
      page: 1,
      results: [image()]
    }))
    const tools = createTylinaMcpOpenImageToolMethods({
      request: request as typeof fetch
    })

    const result = await tools.searchImages({
      query: 'research diagram',
      licensePolicy: 'public-domain',
      aspectRatio: 'wide',
      page: 1,
      limit: 3
    })

    expect(request).toHaveBeenCalledWith(
      'https://api.openverse.org/v1/images/?q=research+diagram&license=cc0%2Cpdm&extension=jpg%2Cjpeg%2Cpng%2Cwebp&mature=false&aspect_ratio=wide&page=1&page_size=3',
      expect.objectContaining({
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store'
      })
    )
    expect(result).toMatchObject({
      available: true,
      source: 'openverse',
      licensePolicy: 'public-domain',
      licenseReviewRequired: true,
      returnedCount: 1,
      results: [{
        id: IMAGE_ID,
        title: 'A useful diagram',
        license: { code: 'cc0', version: '1.0' },
        previewUrl: `https://api.openverse.org/v1/images/${IMAGE_ID}/thumb/`
      }]
    })
    const candidate = (result as Extract<typeof result, { available: true }>)
      .results[0]
    expect(candidate).not.toHaveProperty('metadataSha256')
    expect(candidate).not.toHaveProperty('url')
    expect(JSON.stringify(candidate)).not.toContain('169.254.169.254')
    await tools.searchImages({
      query: 'research diagram',
      licensePolicy: 'public-domain',
      aspectRatio: 'wide',
      page: 1,
      limit: 3
    })
    expect(request).toHaveBeenCalledTimes(1)
  })

  test('keeps reviewable results when Openverse omits optional file-type metadata', async () => {
    const request = vi.fn(async () => json({
      result_count: 1,
      page_count: 1,
      page_size: 1,
      page: 1,
      results: [image({ filetype: null })]
    }))
    const tools = createTylinaMcpOpenImageToolMethods({
      request: request as typeof fetch
    })

    const result = await tools.searchImages({
      query: 'research diagram',
      licensePolicy: 'public-domain',
      page: 1,
      limit: 1
    })

    expect(result).toMatchObject({
      available: true,
      returnedCount: 1,
      omittedCount: 0,
      results: [{ id: IMAGE_ID }]
    })
    expect((result as Extract<typeof result, { available: true }>).results[0])
      .not.toHaveProperty('fileType')
  })

  test('imports by id after current license validation through the fixed raster proxy', async () => {
    const searchResponse = {
      result_count: 1,
      page_count: 1,
      page_size: 1,
      page: 1,
      results: [image()]
    }
    const request = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith(`/images/${IMAGE_ID}/`)) return json(image())
      if (url.endsWith(`/images/${IMAGE_ID}/thumb/`)) {
        return new Response(PNG, {
          headers: {
            'content-type': 'image/png',
            'content-length': String(PNG.byteLength)
          }
        })
      }
      return json(searchResponse)
    })
    const fileCommand = vi.fn(async () => ({
      applied: true,
      saved: true,
      sha256: 'internal-version'
    }))
    const tools = createTylinaMcpOpenImageToolMethods({
      request: request as typeof fetch,
      fileCommand
    })

    const imported = await tools.importImage({
      id: IMAGE_ID,
      licensePolicy: 'adaptable',
      destination: 'assets/diagram.png'
    })
    expect(imported).toMatchObject({
      status: 'written',
      source: 'openverse',
      id: IMAGE_ID,
      destination: 'assets/diagram.png',
      mimeType: 'image/png',
      bytes: PNG.byteLength,
      attribution: '“A useful diagram” by Ada Example is marked CC0 1.0.',
      write: { applied: true, saved: true }
    })
    expect(imported.write).toEqual({ applied: true, saved: true })
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      `https://api.openverse.org/v1/images/${IMAGE_ID}/`,
      `https://api.openverse.org/v1/images/${IMAGE_ID}/thumb/`
    ])
    expect(fileCommand).toHaveBeenCalledWith({
      kind: 'file-command',
      tool: 'tylina_write_resource',
      args: {
        file: 'assets/diagram.png',
        contentsBase64: Buffer.from(PNG).toString('base64'),
        expectedSha256: null,
        resourceKind: 'image'
      }
    }, undefined)
  })

  test('revalidates current licenses and raster bytes without hidden search-session state', async () => {
    const fileCommand = vi.fn(async () => ({ applied: true, saved: true }))
    const deniedRequest = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith(`/images/${IMAGE_ID}/`)
        ? json(image({ license: 'by' }))
        : new Response(PNG, { headers: { 'content-type': 'image/png' } }))
    const denied = createTylinaMcpOpenImageToolMethods({
      request: deniedRequest as typeof fetch,
      fileCommand
    })
    await expect(denied.importImage({
      id: IMAGE_ID,
      licensePolicy: 'public-domain',
      destination: 'diagram.png'
    })).rejects.toThrow(/license policy/i)

    const unstable = createTylinaMcpOpenImageToolMethods({
      request: vi.fn(async () => json({
        result_count: 0, page_count: 0, page_size: 1, page: 1, results: [],
        warnings: [{ code: 'partially invalid request parameter' }]
      })) as typeof fetch
    })
    await expect(unstable.searchImages({
      query: 'diagram', licensePolicy: 'adaptable', page: 1, limit: 1
    })).resolves.toMatchObject({ available: false, error: expect.stringMatching(/unstable/i) })

    const invalidRaster = createTylinaMcpOpenImageToolMethods({
      request: vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        return url.endsWith('/thumb/')
          ? new Response('not png', { headers: { 'content-type': 'image/png' } })
          : url.endsWith(`/images/${IMAGE_ID}/`)
            ? json(image())
            : json({ result_count: 1, page_count: 1, page_size: 1, page: 1,
                results: [image()] })
      }) as typeof fetch,
      fileCommand
    })
    await expect(invalidRaster.importImage({
      id: IMAGE_ID,
      licensePolicy: 'adaptable',
      destination: 'diagram.png'
    })).rejects.toThrow(/bytes do not match/i)
    expect(fileCommand).not.toHaveBeenCalled()
  })

  test('rejects invalid options and workspace destinations before making a network request', async () => {
    const request = vi.fn(async () => json(image()))
    const tools = createTylinaMcpOpenImageToolMethods({
      request: request as typeof fetch,
      fileCommand: vi.fn()
    })

    await expect(tools.searchImages({
      query: 'diagram',
      licensePolicy: 'adaptable',
      page: 0,
      limit: 1
    })).resolves.toMatchObject({ available: false, error: expect.stringMatching(/page/i) })
    await expect(tools.importImage({
      id: IMAGE_ID,
      licensePolicy: 'adaptable',
      destination: '../outside.png'
    })).rejects.toThrow(/workspace-relative/i)
    await expect(tools.importImage({
      id: IMAGE_ID,
      licensePolicy: 'adaptable',
      destination: 'assets/diagram.svg'
    })).rejects.toThrow(/\.png/i)
    expect(request).not.toHaveBeenCalled()
  })
})
