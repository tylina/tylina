import { describe, expect, test } from 'vitest'
import {
  applyPreamblePreviewDraft, applyPreambleSelection, applySelectedSourceRange,
  createEditorCompileRequestKey, createInitialEditorState, createSourceRangeForSelection
} from '../../../../../../packages/editor/src/editor/state'

describe('Preamble draft selection ownership', () => {
  const original = createInitialEditorState('Body.')
  const source = '//abcdef\nBody.'
  const filePath = original.workspace.mainFilePath
  const range = (start: number, end = start) => createSourceRangeForSelection({
    source, mainFilePath: filePath, selection: { start, end }
  })!
  const draft = applyPreamblePreviewDraft(original, { sessionId: 7, draftSource: source,
    sourceRange: range(0, 9), selectedSourceRange: range(5) })

  test('uses the local draft bounds while preserving canonical range validation', () => {
    expect(applySelectedSourceRange(original, range(8))).toBe(original)
    const selected = applyPreambleSelection(draft, 7, range(6, 8))
    expect(selected.selectedSourceRange).toEqual(range(6, 8))
    expect(selected.preamblePreview?.selectedSourceRange).toEqual(range(6, 8))
    expect(selected.workspace).toBe(original.workspace)
    expect(createEditorCompileRequestKey(selected)).toBe(createEditorCompileRequestKey(draft))
    expect(applyPreambleSelection(selected, 7, range(6, 8))).toBe(selected)
  })

  test('rejects another session, file, hidden suffix and out-of-draft range', () => {
    expect(applyPreambleSelection(draft, 8, range(8))).toBe(draft)
    expect(applyPreambleSelection(draft, 7, { ...range(8), filePath: '/other.typ' })).toBe(draft)
    expect(applyPreambleSelection(draft, 7, range(10))).toBe(draft)
    const invalid = { ...range(8), end: { ...range(8).end, offset: 100 } }
    expect(applyPreambleSelection(draft, 7, invalid)).toBe(draft)
    expect(applyPreambleSelection(original, 7, range(8))).toBe(original)
  })
})
