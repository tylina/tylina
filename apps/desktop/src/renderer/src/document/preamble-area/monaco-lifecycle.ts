import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export function clearDocumentPreambleAreaDecorations({
  model,
  trackedRangeDecorationId,
  hiddenSuffixDecorations
}: {
  model: monaco.editor.ITextModel
  trackedRangeDecorationId: string | null
  hiddenSuffixDecorations: monaco.editor.IEditorDecorationsCollection | null
}): void {
  if (model.isDisposed()) {
    return
  }

  if (trackedRangeDecorationId) {
    model.deltaDecorations([trackedRangeDecorationId], [])
  }
  hiddenSuffixDecorations?.clear()
}
