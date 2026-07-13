export interface TinymistDocumentTrace {
  tracingData: string | null
  tracingUrl: string | null
}

export const TINYMIST_PERFETTO_ORIGIN = 'https://ui.perfetto.dev'

export function createPerfettoOpenTraceMessage({
  buffer,
  title,
  url
}: {
  buffer: ArrayBuffer
  title: string
  url: string
}) {
  return {
    perfetto: {
      buffer,
      title,
      url
    }
  }
}

export function readTinymistDocumentTrace(value: unknown): TinymistDocumentTrace {
  if (!isRecord(value) || !Array.isArray(value.messages)) {
    throw new Error('Tinymist returned an invalid profiling report')
  }
  const response = value.messages.find(
    (message) => isRecord(message) && message.id === 0
  )
  if (!isRecord(response)) {
    throw new Error('Tinymist returned no profiling trace')
  }
  if (isRecord(response.error)) {
    throw new Error(
      typeof response.error.message === 'string'
        ? response.error.message
        : 'Tinymist profiling failed'
    )
  }
  const result = isRecord(response.result) ? response.result : null
  const tracingData = result && typeof result.tracingData === 'string'
    ? result.tracingData
    : null
  const tracingUrl = result && typeof result.tracingUrl === 'string'
    ? result.tracingUrl
    : null
  if (!tracingData && !tracingUrl) {
    throw new Error('Tinymist returned no trace data or URL')
  }
  return { tracingData, tracingUrl }
}

export async function loadTinymistDocumentTraceBuffer(
  trace: TinymistDocumentTrace,
  loadTraceUrl?: (request: { url: string }) => Promise<ArrayBuffer>
): Promise<ArrayBuffer> {
  if (trace.tracingData) {
    return new TextEncoder().encode(trace.tracingData).buffer
  }
  if (!loadTraceUrl) {
    throw new Error('Desktop profiling trace transport is unavailable')
  }
  return loadTraceUrl({ url: trace.tracingUrl! })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
