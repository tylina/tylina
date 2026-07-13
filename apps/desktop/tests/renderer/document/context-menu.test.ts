import { describe, expect, test, vi } from 'vitest'

import type { EditorCommandsApi } from '../../../src/shared/editor-commands'
import {
  applySelectedSourceRange,
  applyRenderedSvgPages,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../src/renderer/src/editor/state'
import { openDocumentContextMenu } from '../../../src/renderer/src/document/context-menu'

describe('Document context menu', () => {
  test('uses the canonical selection and routes an accepted cut', async () => {
    const source = '= Selected\n'
    const state = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [{
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }]),
      createSourceRangeForSelection({
        source,
        mainFilePath: '/untitled/main.typ',
        selection: { start: 2, end: 10 }
      })
    )
    const commands = {
      showDocumentContextMenu: vi.fn().mockResolvedValue({ command: 'cut' })
    } as unknown as EditorCommandsApi
    const sourceCommands = { cut: vi.fn(), paste: vi.fn() }

    openDocumentContextMenu({
      commands,
      state,
      hasDocumentIntelligence: true,
      hasSourceLens: false,
      sourceCommands
    })
    await Promise.resolve()

    expect(commands.showDocumentContextMenu).toHaveBeenCalledWith({
      selectedText: 'Selected',
      canEdit: true
    })
    expect(sourceCommands.cut).toHaveBeenCalledOnce()
  })
})
