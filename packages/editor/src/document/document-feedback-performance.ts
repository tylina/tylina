export type DocumentFeedbackPerformancePhase =
  | 'target-query'
  | 'positions-query'
  | 'selection-query'

export interface DocumentFeedbackPerformanceSample {
  phase: DocumentFeedbackPerformancePhase
  durationMs: number
}

export type DocumentFeedbackPerformanceObserver = (
  sample: DocumentFeedbackPerformanceSample
) => void

export function measureDocumentFeedbackQuery<T>(
  observer: DocumentFeedbackPerformanceObserver | undefined,
  phase: DocumentFeedbackPerformancePhase,
  operation: () => Promise<T>
): Promise<T> {
  if (!observer) return operation()

  const startedAt = performance.now()
  return operation().finally(() => {
    try {
      observer({
        phase,
        durationMs: performance.now() - startedAt
      })
    } catch (error) {
      console.warn('Document feedback performance observer failed', error)
    }
  })
}
