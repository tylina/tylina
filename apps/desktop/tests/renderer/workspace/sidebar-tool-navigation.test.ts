import { describe, expect, test, vi } from 'vitest'

import {
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { navigateFromWorkspaceSidebarTool } from '../../../src/renderer/src/workspace/sidebar-tool-navigation'

describe('workspace sidebar tool navigation', () => {
  test('returns keyboard ownership to Document immediately for a main-document item', () => {
    const initialState = createInitialEditorState('= Introduction\n\nBody')
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        mode: 'source' as const,
        activeEditingSurface: 'source' as const
      }
    }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn(() => new Promise<never>(() => undefined))
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath: initialState.workspace.mainFilePath,
      selection: { start: 0, end: 14 },
      requestDocumentFocus
    })

    expect(stateRef.current.activeEditingSurface).toBe('document')
    expect(stateRef.current.mode).toBe('split')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
    expect(stateRef.current.selectedSourceRange?.end.offset).toBe(14)
    expect(requestDocumentFocus).toHaveBeenCalledTimes(1)
  })

  test('keeps cross-file items in Split Source without requesting Document focus', () => {
    const initialState = createInitialEditorState('= Main')
    const filePath = '/untitled/chapter.typ'
    const stateRef: { current: EditorState } = {
      current: {
        ...initialState,
        workspace: {
          ...initialState.workspace,
          files: {
            ...initialState.workspace.files,
            [filePath]: { path: filePath, contents: '= Chapter' }
          }
        }
      }
    }
    const requestDocumentFocus = vi.fn()

    navigateFromWorkspaceSidebarTool({
      documentIntelligence: {
        documentTargetForSourceOffset: vi.fn()
      },
      editorStateRef: stateRef,
      setEditorState(update) {
        stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
      },
      filePath,
      selection: { start: 0, end: 9 },
      requestDocumentFocus
    })

    expect(stateRef.current.mode).toBe('split')
    expect(stateRef.current.activeEditingSurface).toBe('source')
    expect(requestDocumentFocus).not.toHaveBeenCalled()
  })
})
