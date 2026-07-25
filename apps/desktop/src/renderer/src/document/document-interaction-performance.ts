export type DocumentInteractionPerformancePhase =
  | 'drag-anchor-query'
  | 'drag-focus-query'
  | 'drag-selection-dispatch'
  | 'deletion-target-query'
  | 'deletion-validation-query'
  | 'deletion-apply'

export interface DocumentInteractionPerformanceSample {
  phase: DocumentInteractionPerformancePhase
  durationMs: number
}

export type DocumentInteractionPerformanceObserver = (
  sample: DocumentInteractionPerformanceSample
) => void

export function measureDocumentInteraction<T>(
  observer: DocumentInteractionPerformanceObserver | undefined,
  phase: DocumentInteractionPerformancePhase,
  operation: () => T
): T {
  if (!observer) return operation()

  const startedAt = performance.now()
  try {
    return operation()
  } finally {
    emitSample(observer, {
      phase,
      durationMs: performance.now() - startedAt
    })
  }
}

export function measureDocumentInteractionPromise<T>(
  observer: DocumentInteractionPerformanceObserver | undefined,
  phase: DocumentInteractionPerformancePhase,
  operation: () => Promise<T>
): Promise<T> {
  if (!observer) return operation()

  const startedAt = performance.now()
  return operation().finally(() => {
    emitSample(observer, {
      phase,
      durationMs: performance.now() - startedAt
    })
  })
}

function emitSample(
  observer: DocumentInteractionPerformanceObserver,
  sample: DocumentInteractionPerformanceSample
): void {
  try {
    observer(sample)
  } catch (error) {
    console.warn('Document interaction performance observer failed', error)
  }
}
