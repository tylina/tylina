// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import { createDocumentFeedbackRevealKey } from '../../../../../packages/editor/src/document/document-pane'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import type { DocumentFindController } from '../../../../../packages/editor/src/document/find/use-document-find'

describe('Document feedback reveal identity', () => {
  test('changes when a rejected placeholder restores the same stable caret', () => {
    const initial = createInitialEditorState('Alpha\nBeta')
    const filePath = initial.workspace.mainFilePath
    const stableRange = sourceRange(filePath, 5)
    const skippedRange = sourceRange(filePath, 6)
    const state = applySelectedSourceRange(initial, stableRange)
    const recovered: EditorState = {
      ...state,
      documentAnchorPageCountRecovery: {
        direction: 'down',
        skippedRange,
        stableRange
      }
    }

    expect(revealKey(recovered)).not.toBe(revealKey(state))
  })
})

function revealKey(state: EditorState): string | null {
  return createDocumentFeedbackRevealKey({
    state,
    sourceLensDraft: null,
    documentFind: { overlayBoxes: [] } as unknown as DocumentFindController,
    documentFocusRequest: 0
  })
}

function sourceRange(filePath: string, offset: number) {
  return {
    filePath,
    start: { path: filePath, offset, line: 0, column: offset },
    end: { path: filePath, offset, line: 0, column: offset }
  }
}
