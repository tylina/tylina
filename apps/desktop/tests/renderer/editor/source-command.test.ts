// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  executeSourceCommand,
  executeSourceCommandAtRange
} from '../../../../../packages/editor/src/editor/source-command'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'

const runtimes: EditorSourceRuntime[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const runtime of runtimes.splice(0)) runtime.dispose()
})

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
      api: {
        prepareSourceCommand,
        validateWorkspace: vi.fn(async () => ({ valid: false }))
      },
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

  test('rebases a Document command over synchronous typing instead of dropping Tab', async () => {
    const harness = createDocumentCommandHarness('- item')
    let resolveFirst!: (plan: {
      edits: Array<{ startOffset: number; endOffset: number; replacement: string }>
      selectionStartOffset: number
      selectionEndOffset: number
    }) => void
    const prepareSourceCommand = vi.fn(({ source }: { source: string }) => {
      if (source === '- item') {
        return new Promise((resolve) => { resolveFirst = resolve })
      }
      return Promise.resolve({
        edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
        selectionStartOffset: source.length + 2,
        selectionEndOffset: source.length + 2
      })
    })
    const execution = executeSourceCommand({
      api: {
        prepareSourceCommand,
        validateWorkspace: vi.fn(async () => ({ valid: true }))
      } as never,
      command: 'indentList',
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    })

    await vi.waitFor(() => expect(prepareSourceCommand).toHaveBeenCalledOnce())
    harness.commands.insertText('x')
    resolveFirst({
      edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
      selectionStartOffset: '- item'.length + 2,
      selectionEndOffset: '- item'.length + 2
    })

    expect(await execution).toBe(true)
    expect(harness.runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('  - itemx')
    expect(prepareSourceCommand.mock.calls.map(([request]) => request.source))
      .toEqual(['- item', '- itemx'])
  })

  test('serializes repeated Document commands in keyboard order', async () => {
    const harness = createDocumentCommandHarness('item')
    let resolveFirst!: (plan: {
      edits: Array<{ startOffset: number; endOffset: number; replacement: string }>
      selectionStartOffset: number
      selectionEndOffset: number
    }) => void
    const prepareSourceCommand = vi.fn((request: {
      source: string
      command: string
    }) => {
      if (request.command === 'indentList') {
        return new Promise((resolve) => { resolveFirst = resolve })
      }
      return Promise.resolve({
        edits: [{
          startOffset: request.source.length,
          endOffset: request.source.length,
          replacement: 'O'
        }],
        selectionStartOffset: request.source.length + 1,
        selectionEndOffset: request.source.length + 1
      })
    })
    const common = {
      api: {
        prepareSourceCommand,
        validateWorkspace: vi.fn(async () => ({ valid: true }))
      } as never,
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    }
    const first = executeSourceCommand({ ...common, command: 'indentList' })
    const second = executeSourceCommand({ ...common, command: 'outdentList' })

    await vi.waitFor(() => expect(prepareSourceCommand).toHaveBeenCalledOnce())
    resolveFirst({
      edits: [{ startOffset: 4, endOffset: 4, replacement: 'I' }],
      selectionStartOffset: 5,
      selectionEndOffset: 5
    })

    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(prepareSourceCommand.mock.calls.map(([request]) => request.command))
      .toEqual(['indentList', 'outdentList'])
    expect(harness.runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('itemIO')
  })

  test('aborts instead of spinning when the model and repository snapshot diverge', async () => {
    const harness = createDocumentCommandHarness('item')
    const snapshot = harness.runtime.repository.getSnapshot()
    let snapshotReads = 0
    vi.spyOn(harness.runtime.repository, 'getSnapshot').mockImplementation(() => {
      snapshotReads += 1
      if (snapshotReads === 1) return snapshot
      if (snapshotReads < 4) {
        return { ...snapshot, files: new Map() }
      }
      throw new Error('repository mismatch was retried without yielding')
    })
    const prepareSourceCommand = vi.fn()

    await expect(executeSourceCommand({
      api: {
        prepareSourceCommand,
        validateWorkspace: vi.fn()
      } as never,
      command: 'indentList',
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    })).resolves.toBe(false)

    expect(snapshotReads).toBe(2)
    expect(prepareSourceCommand).not.toHaveBeenCalled()
  })

  test('falls back from list Tab to native tab-stop indentation', async () => {
    const harness = createDocumentCommandHarness('Paragraph', 4)
    const prepareSourceCommand = vi.fn(async (request: {
      command: string
      source: string
    }) => request.command === 'indentLines'
      ? {
          edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
          selectionStartOffset: request.source.length + 2,
          selectionEndOffset: request.source.length + 2
        }
      : null)

    const applied = await executeSourceCommand({
      api: {
        prepareSourceCommand,
        validateWorkspace: vi.fn(async () => ({ valid: true }))
      } as never,
      command: 'indentList',
      fallback: { kind: 'tab', indent: true },
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    })

    expect(applied).toBe(true)
    expect(prepareSourceCommand.mock.calls.map(([request]) => request.command))
      .toEqual(['indentList'])
    expect(harness.runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('Para  graph')
  })

  test('preserves Document source when the whole-workspace candidate is invalid', async () => {
    const harness = createDocumentCommandHarness('Text')
    const validateWorkspace = vi.fn(async () => ({
      valid: false,
      error: 'candidate does not compile'
    }))

    const applied = await executeSourceCommand({
      api: {
        prepareSourceCommand: vi.fn(async () => ({
          edits: [{ startOffset: 0, endOffset: 4, replacement: '*Text*' }],
          selectionStartOffset: 1,
          selectionEndOffset: 5
        })),
        validateWorkspace
      } as never,
      command: 'toggleStrong',
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    })

    expect(applied).toBe(false)
    expect(harness.runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('Text')
    expect(validateWorkspace).toHaveBeenCalledOnce()
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({ contents: '*Text*' })
        })
      })
    })
  })

  test('preserves Document source for an invalid command at a captured block range', async () => {
    const harness = createDocumentCommandHarness('= Heading')
    const range = createSourceRangeForSelection({
      source: '= Heading',
      mainFilePath: '/untitled/main.typ',
      selection: { start: 0, end: 9 }
    })
    expect(range).not.toBeNull()
    const validateWorkspace = vi.fn(async () => ({ valid: false }))

    const applied = await executeSourceCommandAtRange({
      api: {
        prepareSourceCommand: vi.fn(async () => ({
          edits: [{ startOffset: 0, endOffset: 9, replacement: 'Heading' }],
          selectionStartOffset: 0,
          selectionEndOffset: 7
        })),
        validateWorkspace
      } as never,
      command: 'setParagraph',
      range: range!,
      state: harness.stateRef.current,
      repository: harness.runtime.repository,
      documentCommands: harness.commands
    })

    expect(applied).toBe(false)
    expect(harness.runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe('= Heading')
    expect(validateWorkspace).toHaveBeenCalledOnce()
  })
})

function createDocumentCommandHarness(
  source: string,
  caretOffset = source.length
): {
  runtime: EditorSourceRuntime
  commands: DocumentSourceCommands
  stateRef: { current: EditorState }
} {
  const initial = createInitialEditorState(source)
  const selected = applySelectedSourceRange(initial, createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection: { start: caretOffset, end: caretOffset }
  }))
  const stateRef: { current: EditorState } = { current: selected }
  const runtime = new EditorSourceRuntime({ workspace: selected.workspace })
  runtimes.push(runtime)
  const commands = new DocumentSourceCommands({
    repository: () => runtime.repository,
    getState: () => stateRef.current,
    setState(update) {
      stateRef.current = update(stateRef.current)
    }
  })
  return { runtime, commands, stateRef }
}
