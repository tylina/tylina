import { describe, expect, test, vi } from 'vitest'

import {
  applyTextEditToActiveMonacoEditor,
  formatActiveMonacoEditor,
  insertIntoActiveMonacoEditor,
  readActiveMonacoCommandSelection,
  registerMonacoCommandTarget
} from '../../../../src/renderer/src/source-editor/monaco/active-editor-command'

describe('active Monaco menu commands', () => {
  test('runs Monaco document formatting on the latest active source surface', () => {
    const firstRun = vi.fn()
    const secondRun = vi.fn()
    const first = registerMonacoCommandTarget(createEditor(firstRun))
    const second = registerMonacoCommandTarget(createEditor(secondRun))
    first.activate()
    second.activate()

    expect(formatActiveMonacoEditor()).toBe(true)
    expect(secondRun).toHaveBeenCalledOnce()
    expect(firstRun).not.toHaveBeenCalled()

    second.dispose()
    expect(formatActiveMonacoEditor()).toBe(true)
    expect(firstRun).toHaveBeenCalledOnce()
    first.dispose()
  })

  test('does nothing without a registered Monaco editor', () => {
    expect(formatActiveMonacoEditor()).toBe(false)
  })

  test('applies an Insert menu edit to the active Monaco selection as one undo unit', () => {
    let source = 'BeforeTextAfter'
    const pushUndoStop = vi.fn(() => true)
    const focus = vi.fn()
    const setSelection = vi.fn()
    const editor = {
      focus,
      getAction: () => null,
      getModel: () => ({
        getValue: () => source,
        getOffsetAt: (position: { column: number }) => position.column - 1,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
      }),
      getSelection: () => ({
        getStartPosition: () => ({ lineNumber: 1, column: 'Before'.length + 1 }),
        getEndPosition: () => ({ lineNumber: 1, column: 'BeforeText'.length + 1 })
      }),
      pushUndoStop,
      executeEdits: (_owner: string, edits: Array<{ range: {
        startColumn: number
        endColumn: number
      }; text: string }>) => {
        const edit = edits[0]
        const start = edit.range.startColumn - 1
        const end = edit.range.endColumn - 1
        source = source.slice(0, start) + edit.text + source.slice(end)
        return true
      },
      setSelection
    }
    const target = registerMonacoCommandTarget(editor)
    target.activate()

    expect(insertIntoActiveMonacoEditor('strong-emphasis')).toBe(true)
    expect(source).toBe('Before*Text*After')
    expect(pushUndoStop).toHaveBeenCalledTimes(2)
    expect(setSelection).toHaveBeenCalledWith({
      startLineNumber: 1,
      startColumn: 'Before'.length + 1,
      endLineNumber: 1,
      endColumn: 'Before*Text*'.length + 1
    })
    expect(focus).toHaveBeenCalledOnce()
    target.dispose()
  })

  test('applies an underline format command to the exact active Monaco selection', () => {
    let source = 'Text'
    const editor = {
      focus: () => undefined,
      getAction: () => null,
      getModel: () => ({
        getValue: () => source,
        getOffsetAt: (position: { column: number }) => position.column - 1,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
      }),
      getSelection: () => ({
        getStartPosition: () => ({ lineNumber: 1, column: 1 }),
        getEndPosition: () => ({ lineNumber: 1, column: source.length + 1 })
      }),
      executeEdits: (_owner: string, edits: Array<{ text: string }>) => {
        source = edits[0].text
        return true
      },
      setSelection: () => undefined
    }
    const target = registerMonacoCommandTarget(editor)
    target.activate()

    expect(insertIntoActiveMonacoEditor('underline')).toBe(true)
    expect(source).toBe('#underline[Text]')
    target.dispose()
  })

  test('captures the exact active canonical Monaco surface and selection', () => {
    const editor = {
      focus: () => undefined,
      getAction: () => null,
      getModel: () => ({
        getValue: () => 'source',
        getOffsetAt: (position: { column: number }) => position.column - 1,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
      }),
      getSelection: () => ({
        getStartPosition: () => ({ lineNumber: 1, column: 2 }),
        getEndPosition: () => ({ lineNumber: 1, column: 5 })
      })
    }
    const target = registerMonacoCommandTarget(editor, {
      surface: 'prefix',
      getFilePath: () => '/project/main.typ'
    })
    target.activate()

    expect(readActiveMonacoCommandSelection()).toEqual({
      surface: 'prefix',
      filePath: '/project/main.typ',
      value: 'source',
      start: 1,
      end: 4
    })
    target.dispose()
  })

  test('applies a captured Lens-local tool edit without moving focus out of the tool', () => {
    let source = 'ab'
    let selection = { start: 1, end: 1 }
    const focus = vi.fn()
    const editor = {
      focus,
      getAction: () => null,
      getModel: () => ({
        getValue: () => source,
        getOffsetAt: (position: { column: number }) => position.column - 1,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
      }),
      getSelection: () => ({
        getStartPosition: () => ({ lineNumber: 1, column: selection.start + 1 }),
        getEndPosition: () => ({ lineNumber: 1, column: selection.end + 1 })
      }),
      pushUndoStop: () => true,
      executeEdits: (_owner: string, edits: Array<{ range: {
        startColumn: number
        endColumn: number
      }; text: string }>) => {
        const edit = edits[0]
        const start = edit.range.startColumn - 1
        const end = edit.range.endColumn - 1
        source = source.slice(0, start) + edit.text + source.slice(end)
        return true
      },
      setSelection: (next: {
        startColumn: number
        endColumn: number
      }) => {
        selection = { start: next.startColumn - 1, end: next.endColumn - 1 }
      }
    }
    const target = registerMonacoCommandTarget(editor, { surface: 'lens' })
    target.activate()

    expect(applyTextEditToActiveMonacoEditor({
      surface: 'lens',
      expectedValue: 'ab',
      selection: { start: 1, end: 1 },
      text: 'X',
      source: 'symbol-palette'
    })).toEqual({ value: 'aXb', selection: { start: 2, end: 2 } })
    expect(source).toBe('aXb')
    expect(focus).not.toHaveBeenCalled()
    target.dispose()
  })
})

function createEditor(run: () => void) {
  return {
    focus: () => undefined,
    getAction: (id: string) => id === 'editor.action.formatDocument' ? { run } : null
  }
}
