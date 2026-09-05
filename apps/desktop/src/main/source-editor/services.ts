import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createDefaultTinymistLspProcessOptions } from './process-options'

export function createDesktopLanguageServices() {
  return {
    sourceEditorLanguageService: createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions()),
    templateLanguageService: createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions())
  }
}
