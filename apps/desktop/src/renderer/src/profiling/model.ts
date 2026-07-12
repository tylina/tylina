export interface ProfilingSummary {
  traceBytes: number
  diagnosticCount: number
  stderrBytes: number
}

export function summarizeProfilingReport(value: unknown): ProfilingSummary {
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
  const result = isRecord(response.result) ? response.result : {}
  const tracingData = typeof result.tracingData === 'string' ? result.tracingData : ''
  const diagnostics = value.messages.find(
    (message) => isRecord(message) && message.method === 'tinymistExt/diagnostics'
  )
  return {
    traceBytes: new TextEncoder().encode(tracingData).byteLength,
    diagnosticCount: isRecord(diagnostics) && isRecord(diagnostics.params)
      ? Object.values(diagnostics.params).reduce<number>(
          (count, entries) => count + (Array.isArray(entries) ? entries.length : 0),
          0
        )
      : 0,
    stderrBytes: typeof value.stderr === 'string' ? value.stderr.length : 0
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
