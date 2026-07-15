import { describe, expect, test, vi } from 'vitest'

import { executeSourceCommand } from '../../../src/renderer/src/editor/source-command'
import { registerMonacoCommandTarget } from '../../../src/renderer/src/source-editor/monaco/active-editor-command'

describe('source format commands', () => {
  test('Cmd+U command toggles an exact underline wrapper off on the second invocation', async () => {
    let source = 'Text'
    let selection = { start: 0, end: source.length }
    const prepareSourceCommand = vi.fn(async ({ source: current }: { source: string }) =>
      current === 'Text'
        ? {
            edits: [{ startOffset: 0, endOffset: 4, replacement: '#underline[Text]' }],
            selectionStartOffset: 0,
            selectionEndOffset: 16
          }
        : {
            edits: [{ startOffset: 0, endOffset: 16, replacement: 'Text' }],
            selectionStartOffset: 0,
            selectionEndOffset: 4
          })
    const editor = {
      focus: () => undefined,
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
      executeEdits: (_owner: string, edits: Array<{
        range: { startColumn: number; endColumn: number }
        text: string
      }>) => {
        const edit = edits[0]
        const start = edit.range.startColumn - 1
        const end = edit.range.endColumn - 1
        source = source.slice(0, start) + edit.text + source.slice(end)
        return true
      },
      setSelection: (next: { startColumn: number; endColumn: number }) => {
        selection = { start: next.startColumn - 1, end: next.endColumn - 1 }
      }
    }
    const target = registerMonacoCommandTarget(editor, { surface: 'source' })
    target.activate()
    const common = {
      api: { prepareSourceCommand },
      command: 'toggleUnderline' as const,
      state: { activeEditingSurface: 'source', sourceLensPreview: null } as never,
      repository: {} as never,
      documentCommands: {} as never
    }

    expect(await executeSourceCommand(common)).toBe(true)
    expect(source).toBe('#underline[Text]')
    expect(selection).toEqual({ start: 0, end: 16 })

    expect(await executeSourceCommand(common)).toBe(true)
    expect(source).toBe('Text')
    expect(selection).toEqual({ start: 0, end: 4 })
    expect(prepareSourceCommand).toHaveBeenCalledTimes(2)
    target.dispose()
  })
})
