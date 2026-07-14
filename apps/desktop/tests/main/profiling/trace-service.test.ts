import { describe, expect, test, vi } from 'vitest'

import { createProfilingTraceService } from '../../../src/main/profiling/trace-service'

describe('profiling trace service', () => {
  test('loads the unmodified trace from the Tinymist loopback server', async () => {
    const fetchTrace = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer
    }))
    const service = createProfilingTraceService({ fetchTrace })

    const result = await service.loadTrace({
      url: 'http://127.0.0.1:49321/'
    })

    expect(new Uint8Array(result)).toEqual(new Uint8Array([1, 2, 3]))
    expect(fetchTrace).toHaveBeenCalledWith(
      'http://127.0.0.1:49321/',
      {
        redirect: 'error',
        headers: { Origin: 'vscode-webview://tylina' }
      }
    )
  })

  test.each([
    'https://ui.perfetto.dev/',
    'http://example.com/',
    'http://localhost:49321/',
    'http://user:password@127.0.0.1:49321/'
  ])('rejects a non-Tinymist trace URL: %s', async (url) => {
    const fetchTrace = vi.fn()
    const service = createProfilingTraceService({ fetchTrace })

    await expect(service.loadTrace({ url })).rejects.toThrow(
      'Tinymist profiling trace must use a local loopback URL'
    )
    expect(fetchTrace).not.toHaveBeenCalled()
  })

  test('surfaces a trace server response error', async () => {
    const service = createProfilingTraceService({
      fetchTrace: async () => ({
        ok: false,
        status: 503,
        arrayBuffer: async () => new ArrayBuffer(0)
      })
    })

    await expect(service.loadTrace({
      url: 'http://127.0.0.1:49321/'
    })).rejects.toThrow('Tinymist trace server returned 503')
  })
})
