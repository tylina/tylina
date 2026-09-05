// @vitest-environment happy-dom

import { act, type MutableRefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  DocumentFunctionArgument,
  SourceCommandPlan
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentStructureSelectionRange,
  applySelectedRenderedSelectionBoxes,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import type {
  DocumentSourceCommands
} from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import {
  createDocumentFunctionArgumentDraft,
  useDocumentFunctionArgumentEditor,
  type DocumentFunctionArgumentEditor
} from '../../../../../packages/editor/src/document/use-document-function-argument-editor'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document function argument editing', () => {
  test('creates an inline Source Lens draft for a provider-confirmed short named value', () => {
    const source = '#stack(dir: ltr, spacing: 0.5em, [One], [Two])'
    const base = createInitialEditorState(source)
    const filePath = base.workspace.mainFilePath
    const selection = sourceRange(filePath, 0, source.length)
    const state = applySelectedRenderedSelectionBoxes(
      applyDocumentStructureSelectionRange(base, selection, {
        enteredByDirection: 'right',
        originKind: 'text-caret',
        originRange: sourceRange(filePath, source.length, source.length)
      }),
      [{ pageIndex: 0, x: 12, y: 20, width: 120, height: 16 }]
    )
    const valueStart = source.indexOf('0.5em')
    const argument = functionArgument(filePath, {
      name: 'spacing',
      value: '0.5em',
      start: valueStart,
      end: valueStart + '0.5em'.length
    })

    expect(createDocumentFunctionArgumentDraft({ state, argument })).toMatchObject({
      range: argument.valueRange,
      ownerRange: selection,
      value: '0.5em',
      originalValue: '0.5em',
      anchorBoxes: state.selectedRenderedSelectionBoxes,
      sourceRevision: state.workspace.sourceRevision,
      presentation: 'inline-function-argument'
    })
  })

  test('creates a node-owned draft for a short positional value', () => {
    const source = '#stack(42)'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const start = source.indexOf('42')
    const range = sourceRange(filePath, start, start + 2)
    const argument: DocumentFunctionArgument = {
      kind: 'positional',
      preview: '42',
      truncated: false,
      valuePreview: '42',
      valueTruncated: false,
      range,
      valueRange: range
    }

    expect(createDocumentFunctionArgumentDraft({
      state,
      argument,
      ownerRange: range,
      anchorBoxes: []
    })).toMatchObject({
      range,
      ownerRange: range,
      value: '42',
      originalValue: '42',
      anchorBoxes: [],
      presentation: 'inline-function-argument'
    })
  })

  test('rejects content, truncated, stale, multiline, long, and unrendered values', () => {
    const source = '#stack(dir: ltr, [One])'
    const selected = applyDocumentStructureSelectionRange(
      createInitialEditorState(source),
      sourceRange('/untitled/main.typ', 0, source.length)
    )
    const state = applySelectedRenderedSelectionBoxes(
      selected,
      [{ pageIndex: 0, x: 12, y: 20, width: 120, height: 16 }]
    )
    const valueStart = source.indexOf('ltr')
    const argument = functionArgument('/untitled/main.typ', {
      name: 'dir',
      value: 'ltr',
      start: valueStart,
      end: valueStart + 3
    })
    const create = (
      candidate: DocumentFunctionArgument,
      candidateState = state
    ) => createDocumentFunctionArgumentDraft({
      state: candidateState,
      argument: candidate
    })

    expect(create({ ...argument, kind: 'content' })).toBeNull()
    expect(create({ ...argument, kind: 'spread' })).toBeNull()
    expect(create({ ...argument, valueTruncated: true })).toBeNull()
    expect(create({ ...argument, valuePreview: 'stale' })).toBeNull()
    expect(create({ ...argument, valuePreview: 'rt\nl' })).toBeNull()
    expect(create({ ...argument, valuePreview: 'x'.repeat(33) })).toBeNull()
    expect(create(argument, selected)).toBeNull()
  })

  test('applies a provider-confirmed remove plan against the captured selection', async () => {
    const source = '#stack(dir: ltr, spacing: 0.5em, [One], [Two])'
    const state = createSelectedState(source)
    const filePath = state.workspace.mainFilePath
    const valueStart = source.indexOf('ltr')
    const argument = functionArgument(filePath, {
      name: 'dir',
      value: 'ltr',
      start: valueStart,
      end: valueStart + 3
    })
    const plan: SourceCommandPlan = {
      edits: [{
        startOffset: argument.range.start.offset,
        endOffset: argument.range.end.offset,
        replacement: ''
      }],
      selectionStartOffset: 0,
      selectionEndOffset: source.length - (
        argument.range.end.offset - argument.range.start.offset
      )
    }
    const prepareFunctionArgumentMutation = vi.fn().mockResolvedValue(plan)
    const applySourceCommandPlanAtCapturedRange = vi.fn().mockReturnValue({
      status: 'applied'
    })
    const harness = await renderEditorHarness({
      state,
      api: { prepareFunctionArgumentMutation },
      documentCommands: { applySourceCommandPlanAtCapturedRange }
    })

    await expect(harness.editor.current!.remove(argument)).resolves.toBe(true)
    expect(prepareFunctionArgumentMutation).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      callStartOffset: 0,
      callEndOffset: source.length,
      mutation: {
        kind: 'remove',
        argumentStartOffset: argument.range.start.offset,
        argumentEndOffset: argument.range.end.offset
      }
    })
    expect(applySourceCommandPlanAtCapturedRange).toHaveBeenCalledWith({
      filePath,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision,
      plan,
      usePlaceholderAnchor: true
    })
  })

  test('starts an exact whole-call draft when adding a named argument', async () => {
    const source = '#stack(dir: ltr)[One]'
    const state = createSelectedState(source)
    const filePath = state.workspace.mainFilePath
    const insertionOffset = source.indexOf(')')
    const insertedSource = ', gutter: 1em'
    const nextSource =
      source.slice(0, insertionOffset) +
      insertedSource +
      source.slice(insertionOffset)
    const plan: SourceCommandPlan = {
      edits: [{
        startOffset: insertionOffset,
        endOffset: insertionOffset,
        replacement: insertedSource
      }],
      selectionStartOffset: 0,
      selectionEndOffset: nextSource.length
    }
    const prepareFunctionArgumentMutation = vi.fn().mockResolvedValue(plan)
    const applySourceCommandPlanAtCapturedRange = vi.fn()
    const harness = await renderEditorHarness({
      state,
      api: { prepareFunctionArgumentMutation },
      documentCommands: { applySourceCommandPlanAtCapturedRange }
    })

    await expect(harness.editor.current!.insertNamed('gutter', '1em'))
      .resolves.toBe(true)
    expect(prepareFunctionArgumentMutation).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath,
      callStartOffset: 0,
      callEndOffset: source.length,
      mutation: { kind: 'insertNamed', name: 'gutter', value: '1em' }
    })
    expect(applySourceCommandPlanAtCapturedRange).not.toHaveBeenCalled()
    expect(harness.openSourceLensDraft).toHaveBeenCalledWith({
      range: state.selectedSourceRange,
      ownerRange: state.selectedSourceRange,
      value: nextSource,
      originalValue: source,
      sourceEditPlan: { replacement: nextSource },
      anchorBoxes: state.selectedRenderedSelectionBoxes,
      sourceRevision: state.workspace.sourceRevision,
      presentation: 'inline-function-argument'
    })
    expect(harness.requestSourceLensFinish).toHaveBeenCalledOnce()
    expect(harness.openSourceLensDraft.mock.invocationCallOrder[0]).toBeLessThan(
      harness.requestSourceLensFinish.mock.invocationCallOrder[0] ?? 0
    )
  })

  test('preserves a named argument when the removal candidate is invalid', async () => {
    const source = '#stack(dir: ltr)[One]'
    const state = createSelectedState(source)
    const filePath = state.workspace.mainFilePath
    const valueStart = source.indexOf('ltr')
    const argument = functionArgument(filePath, {
      name: 'dir',
      value: 'ltr',
      start: valueStart,
      end: valueStart + 3
    })
    const applySourceCommandPlanAtCapturedRange = vi.fn()
    const harness = await renderEditorHarness({
      state,
      api: {
        prepareFunctionArgumentMutation: vi.fn().mockResolvedValue({
          edits: [{
            startOffset: argument.range.start.offset,
            endOffset: argument.range.end.offset,
            replacement: ''
          }],
          selectionStartOffset: 0,
          selectionEndOffset: source.length - (
            argument.range.end.offset - argument.range.start.offset
          )
        }),
        validateWorkspace: vi.fn(async () => ({ valid: false }))
      },
      documentCommands: { applySourceCommandPlanAtCapturedRange }
    })

    await expect(harness.editor.current!.remove(argument)).resolves.toBe(false)
    expect(applySourceCommandPlanAtCapturedRange).not.toHaveBeenCalled()
  })

  test('rejects an insertion plan that edits outside the exact call', async () => {
    const prefix = 'Before '
    const call = '#stack[One]'
    const source = `${prefix}${call}`
    const state = createSelectedState(source, prefix.length, source.length)
    const plan: SourceCommandPlan = {
      edits: [{ startOffset: 0, endOffset: 0, replacement: 'x' }],
      selectionStartOffset: prefix.length,
      selectionEndOffset: source.length + 1
    }
    const harness = await renderEditorHarness({
      state,
      api: {
        prepareFunctionArgumentMutation: vi.fn().mockResolvedValue(plan)
      },
      documentCommands: {
        applySourceCommandPlanAtCapturedRange: vi.fn()
      }
    })

    await expect(harness.editor.current!.insertNamed('spacing', '1em'))
      .resolves.toBe(false)
    expect(harness.openSourceLensDraft).not.toHaveBeenCalled()
    expect(harness.requestSourceLensFinish).not.toHaveBeenCalled()
  })

  test('drops a provider plan when the selection revision changes while it is pending', async () => {
    const source = '#stack(dir: ltr)[One]'
    const state = createSelectedState(source)
    const plan: SourceCommandPlan = {
      edits: [{ startOffset: 6, endOffset: 6, replacement: 'spacing: 1em, ' }],
      selectionStartOffset: 0,
      selectionEndOffset: source.length + 14
    }
    let resolvePlan!: (plan: SourceCommandPlan | null) => void
    const pendingPlan = new Promise<SourceCommandPlan | null>((resolve) => {
      resolvePlan = resolve
    })
    const prepareFunctionArgumentMutation = vi.fn(() => pendingPlan)
    const applySourceCommandPlanAtCapturedRange = vi.fn()
    const harness = await renderEditorHarness({
      state,
      api: { prepareFunctionArgumentMutation },
      documentCommands: { applySourceCommandPlanAtCapturedRange }
    })

    const pending = harness.editor.current!.insertNamed('spacing', '1em')
    harness.state.current = {
      ...state,
      workspace: {
        ...state.workspace,
        sourceRevision: state.workspace.sourceRevision + 1
      }
    }
    resolvePlan(plan)
    await expect(pending).resolves.toBe(false)
    expect(applySourceCommandPlanAtCapturedRange).not.toHaveBeenCalled()
    expect(harness.openSourceLensDraft).not.toHaveBeenCalled()
    expect(harness.requestSourceLensFinish).not.toHaveBeenCalled()
  })
})

async function renderEditorHarness({
  state,
  api,
  documentCommands
}: {
  state: EditorState
  api: Pick<TylinaApi['documentIntelligence'], 'prepareFunctionArgumentMutation'> &
    Partial<Pick<TylinaApi['documentIntelligence'], 'validateWorkspace'>>
  documentCommands: Pick<
    DocumentSourceCommands,
    'applySourceCommandPlanAtCapturedRange'
  >
}) {
  const stateRef: MutableRefObject<EditorState> = { current: state }
  const commandsRef: MutableRefObject<DocumentSourceCommands | null> = {
    current: documentCommands as DocumentSourceCommands
  }
  const editor: MutableRefObject<DocumentFunctionArgumentEditor | null> = {
    current: null
  }
  const openSourceLensDraft = vi.fn<(draft: SourceLensDraft) => void>()
  const requestSourceLensFinish = vi.fn<() => void>()
  const provider = {
    validateWorkspace: async () => ({ valid: true }),
    ...api
  } as Pick<
    TylinaApi['documentIntelligence'],
    'prepareFunctionArgumentMutation' | 'validateWorkspace'
  >
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <EditorHarness
        api={provider}
        commandsRef={commandsRef}
        editor={editor}
        openSourceLensDraft={openSourceLensDraft}
        requestSourceLensFinish={requestSourceLensFinish}
        stateRef={stateRef}
      />
    )
  })
  return {
    editor,
    state: stateRef,
    openSourceLensDraft,
    requestSourceLensFinish
  }
}

function EditorHarness({
  api,
  commandsRef,
  editor,
  openSourceLensDraft,
  requestSourceLensFinish,
  stateRef
}: {
  api: Pick<
    TylinaApi['documentIntelligence'],
    'prepareFunctionArgumentMutation' | 'validateWorkspace'
  >
  commandsRef: MutableRefObject<DocumentSourceCommands | null>
  editor: MutableRefObject<DocumentFunctionArgumentEditor | null>
  openSourceLensDraft: (draft: SourceLensDraft) => void
  requestSourceLensFinish: () => void
  stateRef: MutableRefObject<EditorState>
}) {
  editor.current = useDocumentFunctionArgumentEditor({
    api,
    editorStateRef: stateRef,
    documentCommandsRef: commandsRef,
    openSourceLensDraft,
    requestSourceLensFinish
  })
  return null
}

function createSelectedState(
  source: string,
  start = 0,
  end = source.length
): EditorState {
  const base = createInitialEditorState(source)
  const filePath = base.workspace.mainFilePath
  return applySelectedRenderedSelectionBoxes(
    applyDocumentStructureSelectionRange(
      base,
      sourceRange(filePath, start, end)
    ),
    [{ pageIndex: 0, x: 12, y: 20, width: 120, height: 16 }]
  )
}

function functionArgument(
  filePath: string,
  {
    name,
    value,
    start,
    end
  }: {
    name: string
    value: string
    start: number
    end: number
  }
): DocumentFunctionArgument {
  return {
    kind: 'named',
    name,
    preview: `${name}: ${value}`,
    truncated: false,
    valuePreview: value,
    valueTruncated: false,
    range: sourceRange(filePath, start - name.length - 2, end),
    valueRange: sourceRange(filePath, start, end)
  }
}

function sourceRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
