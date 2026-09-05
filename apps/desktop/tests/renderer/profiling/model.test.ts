import { describe, expect, test, vi } from 'vitest'

import {
  createPerfettoOpenTraceMessage,
  loadTinymistDocumentTraceBuffer,
  readTinymistDocumentTrace
} from '../../../../../packages/editor/src/profiling/model'

describe('Tinymist document profiling trace', () => {
  test('passes Tinymist tracing data through without inventing summary metrics', async () => {
    const trace = readTinymistDocumentTrace({
      messages: [{ id: 0, result: { tracingData: 'trace-event-json' } }]
    })

    expect(trace).toEqual({ tracingData: 'trace-event-json', tracingUrl: null })
    expect(new TextDecoder().decode(await loadTinymistDocumentTraceBuffer(trace))).toBe(
      'trace-event-json'
    )
  })

  test('accepts the local trace server URL returned by Tinymist', () => {
    expect(readTinymistDocumentTrace({
      messages: [{ id: 0, result: { tracingUrl: 'http://127.0.0.1:3000' } }]
    })).toEqual({ tracingData: null, tracingUrl: 'http://127.0.0.1:3000' })
  })

  test('loads a Tinymist URL through the desktop host instead of renderer fetch', async () => {
    const loadTraceUrl = vi.fn(async () => new Uint8Array([4, 5, 6]).buffer)

    const buffer = await loadTinymistDocumentTraceBuffer(
      { tracingData: null, tracingUrl: 'http://127.0.0.1:3000' },
      loadTraceUrl
    )

    expect(new Uint8Array(buffer)).toEqual(new Uint8Array([4, 5, 6]))
    expect(loadTraceUrl).toHaveBeenCalledWith({
      url: 'http://127.0.0.1:3000'
    })
  })

  test('opens the unmodified trace buffer through the Perfetto postMessage protocol', () => {
    const buffer = new Uint8Array([1, 2, 3]).buffer

    expect(createPerfettoOpenTraceMessage({
      buffer,
      title: 'Typst Tracing',
      url: 'http://127.0.0.1:3000'
    })).toEqual({
      perfetto: {
        buffer,
        title: 'Typst Tracing',
        url: 'http://127.0.0.1:3000'
      }
    })
  })

  test('surfaces Tinymist trace errors', () => {
    expect(() => readTinymistDocumentTrace({
      messages: [{ id: 0, error: { message: 'trace unavailable' } }]
    })).toThrow('trace unavailable')
  })
})
