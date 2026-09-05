import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export function clearDocumentPreambleAreaDecorations({
  model,
  hiddenSuffixDecorations
}: {
  model: monaco.editor.ITextModel
  hiddenSuffixDecorations: monaco.editor.IEditorDecorationsCollection | null
}): void {
  if (model.isDisposed()) {
    return
  }

  hiddenSuffixDecorations?.clear()
}
