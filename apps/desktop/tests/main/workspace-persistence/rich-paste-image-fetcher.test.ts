import { describe, expect, test, vi } from 'vitest'

import {
  createRichPasteImageFetcher,
  RichPasteImageFetchError
} from '../../../src/main/workspace-persistence/rich-paste-image-fetcher'

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])

describe('rich paste image fetcher', () => {
  test('decodes supported data images without using the network', async () => {
    const network = createNetwork()
    const fetchImage = createRichPasteImageFetcher(network)

    const result = await fetchImage(`data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`)

    expect(result).toMatchObject({ mimeType: 'image/png', byteLength: pngBytes.length })
    expect(Buffer.from(result.contentsBase64, 'base64')).toEqual(Buffer.from(pngBytes))
    expect(network.fetch).not.toHaveBeenCalled()
  })

  test('downloads public HTTP images without credentials and preserves a safe suggested name', async () => {
    const network = createNetwork({
      response: new Response(pngBytes, {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': String(pngBytes.length)
        }
      })
    })
    const fetchImage = createRichPasteImageFetcher(network)

    const result = await fetchImage('https://example.com/diagrams/alpha.png?version=1')

    expect(result.suggestedName).toBe('alpha.png')
    expect(network.fetch).toHaveBeenCalledWith(
      'https://example.com/diagrams/alpha.png?version=1',
      expect.objectContaining({ credentials: 'omit', redirect: 'manual', method: 'GET' })
    )
  })

  test('rejects private destinations before sending a request', async () => {
    const network = createNetwork({ address: '127.0.0.1' })
    const fetchImage = createRichPasteImageFetcher(network)

    await expect(fetchImage('http://localhost/image.png')).rejects.toMatchObject({
      reason: 'private-host'
    } satisfies Partial<RichPasteImageFetchError>)
    expect(network.fetch).not.toHaveBeenCalled()
  })

  test('rejects redirects to unsupported protocols', async () => {
    const network = createNetwork({
      response: new Response(null, {
        status: 302,
        headers: { location: 'file:///tmp/private.png' }
      })
    })
    const fetchImage = createRichPasteImageFetcher(network)

    await expect(fetchImage('https://example.com/image.png')).rejects.toMatchObject({
      reason: 'unsupported-protocol'
    } satisfies Partial<RichPasteImageFetchError>)
  })

  test('rejects unsupported response types and declared oversized bodies', async () => {
    const unsupported = createRichPasteImageFetcher(createNetwork({
      response: new Response('not an image', {
        status: 200,
        headers: { 'content-type': 'text/plain' }
      })
    }))
    const oversized = createRichPasteImageFetcher(createNetwork({
      response: new Response(pngBytes, {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': String(33 * 1024 * 1024)
        }
      })
    }))

    await expect(unsupported('https://example.com/image')).rejects.toMatchObject({
      reason: 'unsupported-type'
    } satisfies Partial<RichPasteImageFetchError>)
    await expect(oversized('https://example.com/image.png')).rejects.toMatchObject({
      reason: 'too-large'
    } satisfies Partial<RichPasteImageFetchError>)
  })
})

function createNetwork({
  address = '93.184.216.34',
  response = new Response(pngBytes, {
    status: 200,
    headers: { 'content-type': 'image/png' }
  })
}: {
  address?: string
  response?: Response
} = {}) {
  return {
    fetch: vi.fn(async () => response),
    resolveHost: vi.fn(async () => ({ endpoints: [{ address }] }))
  }
}
