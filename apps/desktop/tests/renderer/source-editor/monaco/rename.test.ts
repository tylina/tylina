import { describe, expect, test } from 'vitest'

import {
  createMonacoRenameEditRejection,
  createMonacoRenameRejection,
  RENAME_NOT_AVAILABLE_REASON
} from '../../../../../../packages/editor/src/source-editor/monaco/rename'

describe('Monaco rename feedback', () => {
  test('returns an inline rejection at the exact caret instead of failing silently', () => {
    expect(createMonacoRenameRejection({
      position: { lineNumber: 3, column: 7 },
      reason: RENAME_NOT_AVAILABLE_REASON
    })).toEqual({
      range: {
        startLineNumber: 3,
        startColumn: 7,
        endLineNumber: 3,
        endColumn: 7
      },
      text: '',
      rejectReason: RENAME_NOT_AVAILABLE_REASON
    })
  })

  test('returns a Monaco rejection when Tinymist supplies no applicable edits', () => {
    expect(createMonacoRenameEditRejection('No rename edits')).toEqual({
      edits: [],
      rejectReason: 'No rename edits'
    })
  })
})
