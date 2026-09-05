// @vitest-environment happy-dom

import { beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  initializeTylinaMonacoServices
} from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  setMonacoTextModelEolFromContents
} from '../../../../../../packages/editor/src/editor/source-repository/monaco-text-model'
import {
  applySourceCommandPlan,
  registerTypstEditingCommands
} from '../../../../../../packages/editor/src/source-editor/monaco/typst-editing-commands'

beforeAll(() => initializeTylinaMonacoServices())

describe('Typst Monaco editing commands', () => {
  test('leaves Cmd+Enter and Shift+Cmd+Enter to the editing surface', () => {
    const model = createModel('Paragraph')
    let selection = monaco.Selection.fromPositions(model.getPositionAt(model.getValueLength()))
    const prepareSourceCommand = vi.fn(async () => null)
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const registrations = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    expect(listeners.actions.has('tylina.typst.insert-page-break')).toBe(false)
    expect(listeners.actionKeybindings.has('tylina.typst.insert-line-after-or-page-break'))
      .toBe(false)
    expect(prepareSourceCommand).not.toHaveBeenCalled()
    registrations.forEach((registration) => registration.dispose())
    model.dispose()
  })

  test('applies an exact AST plan as one explicit command undo unit', () => {
    const model = createModel('Text')
    let selection = new monaco.Selection(1, 1, 1, 5)
    const pushUndoStop = vi.fn(() => true)
    const editor = {
      executeEdits: (_source: string, edits: monaco.editor.IIdentifiedSingleEditOperation[]) => {
        model.pushEditOperations([], edits, () => null)
        return true
      },
      getSelection: () => selection,
      pushUndoStop,
      setSelection: (next: monaco.Selection) => { selection = next }
    } as unknown as monaco.editor.IStandaloneCodeEditor

    expect(applySourceCommandPlan(editor, model, 'Text', {
      edits: [{ startOffset: 0, endOffset: 4, replacement: '#underline[Text]' }],
      selectionStartOffset: 0,
      selectionEndOffset: 16
    }, true)).toBe(true)
    expect(model.getValue()).toBe('#underline[Text]')
    expect(pushUndoStop).toHaveBeenCalledTimes(2)
    model.dispose()
  })

  test('rebases a pending list continuation without dropping text typed during the provider request', async () => {
    const model = createModel('- item')
    let selection = monaco.Selection.fromPositions(model.getPositionAt(model.getValueLength()))
    const firstContinue = {
      resolve: undefined as ((value: null) => void) | undefined
    }
    let continueCalls = 0
    const prepareSourceCommand = vi.fn(async (request: {
      source: string
      startOffset: number
      command: string
    }) => {
      if (request.command !== 'continueList') return null
      continueCalls += 1
      if (continueCalls === 1) {
        return new Promise<null>((resolve) => { firstContinue.resolve = resolve })
      }
      return {
        edits: [{
          startOffset: request.startOffset,
          endOffset: request.startOffset,
          replacement: '- '
        }],
        selectionStartOffset: request.startOffset + 2,
        selectionEndOffset: request.startOffset + 2
      }
    })
    const listeners = createEditorListeners()
    const editor = createEditor({ model, getSelection: () => selection, setSelection: (next) => {
      selection = next
    }, listeners })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Enter))
    applyUserEdit(model, model.getValueLength(), '\n')
    selection = monaco.Selection.fromPositions(model.getPositionAt(model.getValueLength()))
    listeners.modelContent?.({ changes: [{ text: '\n' }] } as never)
    await flushMicrotasks()
    expect(firstContinue.resolve).toBeTypeOf('function')

    applyUserEdit(model, model.getValueLength(), 'hello')
    selection = monaco.Selection.fromPositions(model.getPositionAt(model.getValueLength()))
    listeners.modelContent?.({ changes: [{ text: 'hello' }] } as never)
    const resolveFirst = firstContinue.resolve
    if (resolveFirst) resolveFirst(null)
    await flushMicrotasks(8)

    expect(model.getValue()).toBe('- item\n- hello')
    expect(continueCalls).toBeGreaterThanOrEqual(2)
    registration.dispose()
    model.dispose()
  })

  test.each([
    {
      name: 'splits before existing item text',
      initial: '- item',
      caretOffset: 2,
      sourceAfterEnter: '- \nitem',
      plan: {
        edits: [{ startOffset: 3, endOffset: 3, replacement: '- ' }],
        selectionStartOffset: 5,
        selectionEndOffset: 5
      },
      expected: '- \n- item',
      expectedCaret: 5
    },
    {
      name: 'outdents an empty indented item',
      initial: '  - ',
      caretOffset: 4,
      sourceAfterEnter: '  - \n',
      plan: {
        edits: [{ startOffset: 0, endOffset: 5, replacement: '- ' }],
        selectionStartOffset: 2,
        selectionEndOffset: 2
      },
      expected: '- ',
      expectedCaret: 2
    }
  ])('$name after native Enter', async ({
    initial,
    caretOffset,
    sourceAfterEnter,
    plan,
    expected,
    expectedCaret
  }) => {
    const model = createModel(initial)
    let selection = monaco.Selection.fromPositions(model.getPositionAt(caretOffset))
    const prepareSourceCommand = vi.fn(async (request: {
      source: string
      startOffset: number
      command: string
    }) => request.command === 'continueList' ? plan : null)
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Enter))
    applyUserEdit(model, caretOffset, '\n')
    selection = monaco.Selection.fromPositions(model.getPositionAt(caretOffset + 1))
    listeners.modelContent?.({ changes: [{ text: '\n' }] } as never)
    await flushMicrotasks(8)

    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      source: sourceAfterEnter,
      startOffset: caretOffset + 1,
      endOffset: caretOffset + 1,
      command: 'continueList'
    }))
    expect(model.getValue()).toBe(expected)
    expect(model.getOffsetAt(selection.getPosition())).toBe(expectedCaret)
    registration.dispose()
    model.dispose()
  })

  test('toggles selected strong, emph, and raw pairs through provider commands', async () => {
    for (const { marker, command, keyCode } of [
      { marker: '*', command: 'toggleStrong', keyCode: monaco.KeyCode.Digit8 },
      { marker: '_', command: 'toggleEmphasis', keyCode: monaco.KeyCode.Minus },
      { marker: '`', command: 'toggleRaw', keyCode: monaco.KeyCode.Backquote }
    ] as const) {
      const model = createModel('text')
      let selection = new monaco.Selection(1, 1, 1, 5)
      const prepareSourceCommand = vi.fn(async (request: {
        source: string
        command: string
      }) => request.source === 'text'
        ? {
            edits: [{ startOffset: 0, endOffset: 4, replacement: `${marker}text${marker}` }],
            selectionStartOffset: 0,
            selectionEndOffset: 6
          }
        : {
            edits: [{ startOffset: 0, endOffset: 6, replacement: 'text' }],
            selectionStartOffset: 0,
            selectionEndOffset: 4
          })
      const listeners = createEditorListeners()
      const editor = createEditor({
        model,
        getSelection: () => selection,
        setSelection: (next) => { selection = next },
        listeners
      })
      const [registration] = registerTypstEditingCommands({
        editor,
        model,
        prepareSourceCommand: prepareSourceCommand as never
      })
      const keyEvent = () => createKeyEvent(keyCode, {
        browserEvent: { isComposing: false, key: marker } as KeyboardEvent,
        shiftKey: marker !== '`',
        preventDefault: vi.fn(),
        stopPropagation: vi.fn()
      })

      const wrapEvent = keyEvent()
      listeners.keyDown?.(wrapEvent)
      await flushMicrotasks(8)
      expect(model.getValue()).toBe(`${marker}text${marker}`)
      expect(prepareSourceCommand).toHaveBeenLastCalledWith(expect.objectContaining({ command }))
      expect(wrapEvent.preventDefault).toHaveBeenCalledOnce()
      expect(model.getOffsetAt(selection.getStartPosition())).toBe(0)
      expect(model.getOffsetAt(selection.getEndPosition())).toBe(6)

      const unwrapEvent = keyEvent()
      listeners.keyDown?.(unwrapEvent)
      await flushMicrotasks(8)
      expect(model.getValue()).toBe('text')
      expect(prepareSourceCommand).toHaveBeenLastCalledWith(expect.objectContaining({ command }))
      expect(model.getOffsetAt(selection.getStartPosition())).toBe(0)
      expect(model.getOffsetAt(selection.getEndPosition())).toBe(4)

      registration.dispose()
      model.dispose()
    }
  })

  test('handles Tab and Shift+Tab as list commands and Cmd+[ / Cmd+] as line commands', async () => {
    const model = createModel('- item')
    let selection = monaco.Selection.fromPositions(model.getPositionAt(model.getValueLength()))
    const prepareSourceCommand = vi.fn(async (request: {
      source: string
      command: string
    }) => {
      if (request.command === 'indentList' && request.source === '- item') {
        return {
          edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
          selectionStartOffset: '- item'.length + 2,
          selectionEndOffset: '- item'.length + 2
        }
      }
      if (request.command === 'outdentList' && request.source === '  - item') {
        return {
          edits: [{ startOffset: 0, endOffset: 2, replacement: '' }],
          selectionStartOffset: '- item'.length,
          selectionEndOffset: '- item'.length
        }
      }
      if (request.command === 'indentLines' && request.source === '- item') {
        return {
          edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
          selectionStartOffset: '- item'.length + 2,
          selectionEndOffset: '- item'.length + 2
        }
      }
      if (request.command === 'outdentLines' && request.source === '  - item') {
        return {
          edits: [{ startOffset: 0, endOffset: 2, replacement: '' }],
          selectionStartOffset: '- item'.length,
          selectionEndOffset: '- item'.length
        }
      }
      return null
    })
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Tab))
    await flushMicrotasks(8)
    expect(model.getValue()).toBe('  - item')
    expect(model.getOffsetAt(selection.getPosition())).toBe('  - item'.length)

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Tab, { shiftKey: true }))
    await flushMicrotasks(8)
    expect(model.getValue()).toBe('- item')

    await listeners.actions.get('tylina.typst.indent-lines')?.()
    expect(model.getValue()).toBe('  - item')
    await listeners.actions.get('tylina.typst.outdent-lines')?.()
    expect(model.getValue()).toBe('- item')
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'indentList'
    }))
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'outdentList'
    }))
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'indentLines'
    }))
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'outdentLines'
    }))

    registration.dispose()
    model.dispose()
  })

  test('normalizes an explicit ordered list after a native line reorder', async () => {
    const model = createModel('1. first\n3. second')
    let selection = monaco.Selection.fromPositions(model.getPositionAt('1. first\n3. '.length))
    const prepareSourceCommand = vi.fn(async (request: {
      source: string
      command: string
    }) => request.command === 'normalizeOrderedLists' && request.source === '3. second\n1. first'
      ? {
          edits: [
            { startOffset: 0, endOffset: 2, replacement: '1.' },
            { startOffset: '3. second\n'.length, endOffset: '3. second\n1.'.length, replacement: '2.' }
          ],
          selectionStartOffset: 3,
          selectionEndOffset: 3
        }
      : null)
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.UpArrow, { altKey: true }))
    model.setValue('3. second\n1. first')
    selection = monaco.Selection.fromPositions(model.getPositionAt(3))
    listeners.modelContent?.({ changes: [{ text: '3. second\n1. first' }] } as never)
    await flushMicrotasks(8)

    expect(model.getValue()).toBe('1. second\n2. first')
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'normalizeOrderedLists'
    }))
    registration.dispose()
    model.dispose()
  })

  test('uses native Tab insertion but provider-backed line indentation outside a list', async () => {
    const model = createModel('text')
    let selection = monaco.Selection.fromPositions(model.getPositionAt(1))
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: vi.fn(async (request: { command: string; source: string }) => {
        if (request.command === 'indentLines') {
          return {
            edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
            selectionStartOffset: 4,
            selectionEndOffset: 4
          }
        }
        if (request.command === 'outdentLines') {
          return {
            edits: [{ startOffset: 0, endOffset: 2, replacement: '' }],
            selectionStartOffset: 2,
            selectionEndOffset: 2
          }
        }
        return null
      }) as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Tab))
    await flushMicrotasks(8)
    expect(model.getValue()).toBe('t ext')
    expect(model.getOffsetAt(selection.getPosition())).toBe(2)

    await listeners.actions.get('tylina.typst.indent-lines')?.()
    expect(model.getValue()).toBe('  t ext')
    await listeners.actions.get('tylina.typst.outdent-lines')?.()
    expect(model.getValue()).toBe('t ext')

    registration.dispose()
    model.dispose()
  })

  test('keeps Tab code-like inside a provider-confirmed raw block', async () => {
    const source = '```typ\n  let value = 1\n```'
    const model = createModel(source)
    const caretOffset = source.indexOf('let value')
    let selection = monaco.Selection.fromPositions(model.getPositionAt(caretOffset))
    const listeners = createEditorListeners()
    const prepareSourceCommand = vi.fn(async (request: {
      command: string
    }) => {
      if (request.command === 'indentList' || request.command === 'outdentList') {
        return null
      }
      throw new Error(`unexpected command: ${request.command}`)
    })
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Tab))
    await flushMicrotasks(8)
    expect(model.getValue()).toBe('```typ\n    let value = 1\n```')
    expect(model.getOffsetAt(selection.getPosition())).toBe(caretOffset + 2)

    listeners.keyDown?.(createKeyEvent(monaco.KeyCode.Tab, { shiftKey: true }))
    await flushMicrotasks(8)
    expect(model.getValue()).toBe(source)
    expect(model.getOffsetAt(selection.getPosition())).toBe(caretOffset)
    expect(prepareSourceCommand).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ command: 'indentList' })
    )
    expect(prepareSourceCommand).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ command: 'outdentList' })
    )

    registration.dispose()
    model.dispose()
  })

  test('falls back to exact native line indentation when the provider rejects', async () => {
    const model = createModel('alpha\nbeta')
    let selection = new monaco.Selection(1, 3, 2, 3)
    const listeners = createEditorListeners()
    const editor = createEditor({
      model,
      getSelection: () => selection,
      setSelection: (next) => { selection = next },
      listeners
    })
    const prepareSourceCommand = vi.fn(async () => {
      throw new Error('provider unavailable')
    })
    const [registration] = registerTypstEditingCommands({
      editor,
      model,
      prepareSourceCommand: prepareSourceCommand as never
    })

    await listeners.actions.get('tylina.typst.indent-lines')?.()
    expect(model.getValue()).toBe('  alpha\n  beta')
    expect(model.getOffsetAt(selection.getStartPosition())).toBe(4)
    expect(model.getOffsetAt(selection.getEndPosition())).toBe(12)

    await listeners.actions.get('tylina.typst.outdent-lines')?.()
    expect(model.getValue()).toBe('alpha\nbeta')
    expect(model.getOffsetAt(selection.getStartPosition())).toBe(2)
    expect(model.getOffsetAt(selection.getEndPosition())).toBe(8)
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'indentLines'
    }))
    expect(prepareSourceCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'outdentLines'
    }))

    registration.dispose()
    model.dispose()
  })
})

interface EditorListeners {
  actions: Map<string, () => unknown>
  actionKeybindings: Map<string, number[]>
  keyDown?: (event: monaco.IKeyboardEvent) => void
  modelContent?: (event: monaco.editor.IModelContentChangedEvent) => void
}

function createModel(contents: string): monaco.editor.ITextModel {
  const model = monaco.editor.createModel(contents)
  setMonacoTextModelEolFromContents(model, contents)
  return model
}

function createEditorListeners(): EditorListeners {
  return { actions: new Map(), actionKeybindings: new Map() }
}

function createEditor({
  model,
  getSelection,
  setSelection,
  listeners
}: {
  model: monaco.editor.ITextModel
  getSelection(): monaco.Selection
  setSelection(selection: monaco.Selection): void
  listeners: EditorListeners
}): monaco.editor.IStandaloneCodeEditor {
  const disposable = (): monaco.IDisposable => ({ dispose: () => undefined })
  return {
    addAction: (action: monaco.editor.IActionDescriptor) => {
      listeners.actions.set(action.id, action.run as () => unknown)
      listeners.actionKeybindings.set(action.id, action.keybindings ?? [])
      return disposable()
    },
    executeEdits: (
      _source: string,
      edits: monaco.editor.IIdentifiedSingleEditOperation[]
    ) => {
      model.pushEditOperations([], edits, () => null)
      return true
    },
    getDomNode: () => null,
    getSelection,
    onDidChangeCursorSelection: () => disposable(),
    onDidChangeModelContent: (
      listener: (event: monaco.editor.IModelContentChangedEvent) => void
    ) => {
      listeners.modelContent = listener
      return disposable()
    },
    onDidCompositionEnd: () => disposable(),
    onDidCompositionStart: () => disposable(),
    onKeyDown: (listener: (event: monaco.IKeyboardEvent) => void) => {
      listeners.keyDown = listener
      return disposable()
    },
    pushUndoStop: () => true,
    setSelection
  } as unknown as monaco.editor.IStandaloneCodeEditor
}

function createKeyEvent(
  keyCode: monaco.KeyCode,
  overrides: Partial<monaco.IKeyboardEvent> = {}
): monaco.IKeyboardEvent {
  return {
    altKey: false,
    browserEvent: { isComposing: false } as KeyboardEvent,
    ctrlKey: false,
    keyCode,
    metaKey: false,
    preventDefault: () => undefined,
    shiftKey: false,
    stopPropagation: () => undefined,
    ...overrides
  } as unknown as monaco.IKeyboardEvent
}

function applyUserEdit(model: monaco.editor.ITextModel, offset: number, text: string): void {
  const position = model.getPositionAt(offset)
  model.pushEditOperations([], [{
    range: monaco.Range.fromPositions(position),
    text,
    forceMoveMarkers: true
  }], () => null)
}

async function flushMicrotasks(count = 4): Promise<void> {
  for (let index = 0; index < count; index += 1) await Promise.resolve()
}
