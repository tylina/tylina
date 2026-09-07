import type { ObserveEngineOperation } from '@tylina/document-intelligence/protocol'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createDefaultTinymistLspProcessOptions } from './process-options'

export function createDesktopLanguageServices(observeOperation?: ObserveEngineOperation) {
  return {
    sourceEditorLanguageService: createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions(), undefined, observeOperation),
    templateLanguageService: createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions(), undefined, observeOperation)
  }
}
