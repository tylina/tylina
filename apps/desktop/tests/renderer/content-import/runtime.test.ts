import { describe, expect, test, vi } from 'vitest'

import {
  applyCapturedContentImport,
  captureContentImportTarget
} from '../../../../../packages/editor/src/content-import/runtime'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'

describe('content import target capture', () => {
  test('captures the exact active Source Monaco selection without a Document range', () => {
    const initial = createInitialEditorState('Before')
    const state = {
      ...initial,
      mode: 'split' as const,
      activeEditingSurface: 'source' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({
      state,
      activeMonaco: {
        surface: 'source',
        filePath: state.workspace.mainFilePath,
        value: 'Before',
        start: 3,
        end: 3
      }
    })).toEqual({
      surface: 'source',
      filePath: state.workspace.mainFilePath,
      startOffset: 3,
      endOffset: 3,
      expectedSource: 'Before',
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('captures a Document provider range when Document owns focus', () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 2, end: 5 }
    }))

    expect(captureContentImportTarget({ state, activeMonaco: null })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: 2,
      endOffset: 5,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('falls back to the captured end of the main file without a Document caret', () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const state = {
      ...initial,
      activeEditingSurface: 'document' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({ state, activeMonaco: null })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: source.length,
      endOffset: source.length,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('falls back to the captured end of the main file for a stale Monaco surface', () => {
    const initial = createInitialEditorState('Before')
    const state = {
      ...initial,
      mode: 'split' as const,
      activeEditingSurface: 'source' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({
      state,
      activeMonaco: {
        surface: 'preamble',
        filePath: state.workspace.mainFilePath,
        value: 'Before',
        start: 3,
        end: 3
      }
    })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: 'Before'.length,
      endOffset: 'Before'.length,
      expectedSource: 'Before',
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('applies a text import only to the active Preamble draft', () => {
    let value = '#set text()\n'
    let selection = { start: 10, end: 10 }
    const editor = createCommandEditor(
      () => value,
      (next) => { value = next },
      () => selection,
      (next) => { selection = next }
    )
    const targetHandle = registerMonacoCommandTarget(editor, {
      surface: 'preamble',
      getFilePath: () => '/untitled/main.typ'
    })
    targetHandle.activate()
    const pasteAtCapturedRange = vi.fn()

    expect(applyCapturedContentImport({
      target: {
        surface: 'preamble',
        filePath: '/untitled/main.typ',
        startOffset: 10,
        endOffset: 10,
        expectedSource: value,
        expectedRevision: 0
      },
      source: 'size: 12pt',
      resources: [],
      sourceCommands: { pasteAtCapturedRange }
    })).toBe(true)

    expect(value).toBe('#set text(size: 12pt)\n')
    expect(selection).toEqual({ start: 10, end: 20 })
    expect(pasteAtCapturedRange).not.toHaveBeenCalled()
    targetHandle.dispose()
  })

  test('does not publish imported resources from a Preamble draft', () => {
    const pasteAtCapturedRange = vi.fn()
    expect(applyCapturedContentImport({
      target: {
        surface: 'preamble',
        filePath: '/untitled/main.typ',
        startOffset: 0,
        endOffset: 0,
        expectedSource: '',
        expectedRevision: 0
      },
      source: '#image("assets/image.png")',
      resources: [{
        resource: {
          path: '/untitled/assets/image.png',
          kind: 'image',
          contentsBase64: 'AQID'
        },
        relativePath: 'assets/image.png'
      }],
      sourceCommands: { pasteAtCapturedRange }
    })).toBe(false)
    expect(pasteAtCapturedRange).not.toHaveBeenCalled()
  })
})

function createCommandEditor(
  readValue: () => string,
  writeValue: (value: string) => void,
  readSelection: () => { start: number; end: number },
  writeSelection: (selection: { start: number; end: number }) => void
) {
  const model = {
    getValue: readValue,
    getOffsetAt: (position: { column: number }) => position.column - 1,
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
  }
  return {
    focus: vi.fn(),
    getAction: () => null,
    getModel: () => model,
    getSelection: () => ({
      getStartPosition: () => ({ lineNumber: 1, column: readSelection().start + 1 }),
      getEndPosition: () => ({ lineNumber: 1, column: readSelection().end + 1 })
    }),
    pushUndoStop: () => true,
    executeEdits: (_source: string, edits: Array<{
      range: { startColumn: number; endColumn: number }
      text: string
    }>) => {
      const edit = edits[0]
      const start = edit.range.startColumn - 1
      const end = edit.range.endColumn - 1
      const current = readValue()
      writeValue(current.slice(0, start) + edit.text + current.slice(end))
      return true
    },
    setSelection: (next: { startColumn: number; endColumn: number }) => {
      writeSelection({ start: next.startColumn - 1, end: next.endColumn - 1 })
    }
  }
}
