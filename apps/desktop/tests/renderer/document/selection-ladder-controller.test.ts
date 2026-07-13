import { describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { createDocumentSelectionLadderController } from '../../../src/renderer/src/document/selection-ladder-controller'

describe('Document selection ladder controller', () => {
  test('applies a provider parent only while the requested source revision is current', async () => {
    const source = '#box[Text]'
    const child = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 5, end: 9 }
    })!
    const parent = createSourceRangeForSelection({
      source,
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: source.length }
    })!
    let state = applySelectedSourceRange(createInitialEditorState(source), child)
    const api = {
      selectionLadderForSourceRange: vi.fn().mockResolvedValue([child, parent])
    } as unknown as TylinaApi['documentIntelligence']
    const controller = createDocumentSelectionLadderController({
      api,
      state,
      setState(update) {
        state = typeof update === 'function'
          ? (update as (current: EditorState) => EditorState)(state)
          : update
      }
    })

    controller.expand()
    await Promise.resolve()
    await Promise.resolve()

    expect(api.selectionLadderForSourceRange).toHaveBeenCalledWith({
      workspace: expect.any(Object),
      filePath: '/untitled/main.typ',
      startOffset: 5,
      endOffset: 9
    })
    expect(state.selectedSourceRange).toEqual(parent)
  })
})
