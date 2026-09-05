import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'

export type IncrementalSvgDomRenderPhase =
  | 'decode-frame'
  | 'merge-frame'
  | 'read-session-layout'
  | 'render-svg'
  | 'parse-svg'
  | 'patch-svg-dom'
  | 'decorate-pages'
  | 'read-rendered-layout'
  | 'verify-page-content'
  | 'synchronize-local-definitions'
  | 'recover-svg'
  | 'total'

export interface IncrementalSvgDomPerformanceSample {
  phase: IncrementalSvgDomRenderPhase
  durationMs: number
  sourceRevision: number
  frameKind: IncrementalSvgFrame['frameKind']
}

export type IncrementalSvgDomPerformanceObserver = (
  sample: IncrementalSvgDomPerformanceSample
) => void

export interface IncrementalSvgFramePerformanceRecorder {
  measure<T>(phase: IncrementalSvgDomRenderPhase, operation: () => T): T
  finish(): void
}

export function createIncrementalSvgFramePerformanceRecorder(
  observer: IncrementalSvgDomPerformanceObserver | undefined,
  frame: Pick<IncrementalSvgFrame, 'sourceRevision' | 'frameKind'>
): IncrementalSvgFramePerformanceRecorder | null {
  if (!observer) return null

  const totalStartedAt = performance.now()
  return {
    measure(phase, operation) {
      const startedAt = performance.now()
      try {
        return operation()
      } finally {
        emitSample(observer, {
          phase,
          durationMs: performance.now() - startedAt,
          sourceRevision: frame.sourceRevision,
          frameKind: frame.frameKind
        })
      }
    },
    finish() {
      emitSample(observer, {
        phase: 'total',
        durationMs: performance.now() - totalStartedAt,
        sourceRevision: frame.sourceRevision,
        frameKind: frame.frameKind
      })
    }
  }
}

export function measureIncrementalSvgPhase<T>(
  recorder: IncrementalSvgFramePerformanceRecorder | null,
  phase: IncrementalSvgDomRenderPhase,
  operation: () => T
): T {
  return recorder ? recorder.measure(phase, operation) : operation()
}

function emitSample(
  observer: IncrementalSvgDomPerformanceObserver,
  sample: IncrementalSvgDomPerformanceSample
): void {
  try {
    observer(sample)
  } catch (error) {
    console.warn('Incremental SVG performance observer failed', error)
  }
}
