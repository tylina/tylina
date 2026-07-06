import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceEditorFormattingOptions } from './source-editor-language-service-bridge'

export function createSourceEditorFormattingOptions(
  options: monaco.languages.FormattingOptions
): SourceEditorFormattingOptions {
  return {
    tabSize: options.tabSize,
    insertSpaces: options.insertSpaces
  }
}
