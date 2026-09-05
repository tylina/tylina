import type {
  IncrementalSvgDomPerformanceObserver
} from './preview/incremental-svg-performance'
import type {
  DocumentFeedbackPerformanceObserver
} from './document/document-feedback-performance'
import type {
  DocumentInteractionPerformanceObserver
} from './document/document-interaction-performance'
import type {
  EditorCompileRequestObserver
} from './compile/use-compile-queue'
import type {
  DocumentPasteObserver
} from './clipboard/document-paste-observer'

declare global {
  interface Window {
    __tylinaIncrementalSvgPerformanceObserver?: IncrementalSvgDomPerformanceObserver
    __tylinaDocumentFeedbackPerformanceObserver?: DocumentFeedbackPerformanceObserver
    __tylinaDocumentInteractionPerformanceObserver?: DocumentInteractionPerformanceObserver
    __tylinaEditorCompileRequestObserver?: EditorCompileRequestObserver
    __tylinaDocumentPasteObserver?: DocumentPasteObserver
  }
}
