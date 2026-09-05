import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type { SourceCommandPlan } from '@tylina/document-intelligence'
import { computeMinimalMonacoTextEdits } from '../../editor/source-repository/monaco-private'
import { createDocumentFormattingPlan } from '../document-formatting'

/** Use Monaco's text diff to retain unaffected caret positions inside a formatter's broad edit. */
export async function refineDocumentFormattingPlan(model: monaco.editor.ITextModel, plan: SourceCommandPlan): Promise<SourceCommandPlan | null> {
  const version = model.getVersionId()
  const source = model.getValue()
  const edits = plan.edits.map((edit) => {
    const start = model.getPositionAt(edit.startOffset)
    const end = model.getPositionAt(edit.endOffset)
    return { text: edit.replacement, range: { startLineNumber: start.lineNumber, startColumn: start.column,
      endLineNumber: end.lineNumber, endColumn: end.column } }
  })
  const minimal = await computeMinimalMonacoTextEdits(model.uri, edits)
  if (model.isDisposed() || model.getVersionId() !== version || !minimal) return null
  return createDocumentFormattingPlan(source, minimal.map((edit) => ({ newText: edit.text, range: {
    start: { line: edit.range.startLineNumber - 1, character: edit.range.startColumn - 1 },
    end: { line: edit.range.endLineNumber - 1, character: edit.range.endColumn - 1 }
  } })))
}
