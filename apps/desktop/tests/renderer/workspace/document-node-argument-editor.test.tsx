// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type {
  DocumentFunctionArgument,
  DocumentNode,
  SourceRange
} from '@tylina/document-intelligence'

import {
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import {
  useDocumentNodeArgumentEditor,
  type DocumentNodeArgumentEditor
} from '../../../../../packages/editor/src/workspace/use-document-node-argument-editor'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null
let runtime: EditorSourceRuntime | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  runtime?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  root = null
  container = null
  runtime = null
})

describe('document node argument editor', () => {
  test('opens an exact node-owned draft and transfers input to Document', async () => {
    const source = '#stack(spacing: 0.5em)[Body]'
    const initial = {
      ...createInitialEditorState(source),
      mode: 'source' as const,
      activeEditingSurface: 'source' as const
    }
    const node = createArgumentNode(initial, {
      preview: 'spacing: 0.5em',
      value: '0.5em',
      kind: 'named',
      name: 'spacing'
    })
    const beforeOpen = vi.fn()
    const openSourceLensDraft = vi.fn<(draft: SourceLensDraft) => void>()
    const harness = await renderHarness({
      initial,
      beforeOpen,
      openSourceLensDraft
    })

    let outcome: ReturnType<DocumentNodeArgumentEditor['editArgument']> | undefined
    act(() => {
      outcome = harness.editor.current?.editArgument(node)
    })

    expect(outcome).toEqual({ status: 'opened' })
    expect(beforeOpen).toHaveBeenCalledOnce()
    expect(openSourceLensDraft).toHaveBeenCalledWith({
      range: node.argument?.valueRange,
      ownerRange: node.range,
      value: '0.5em',
      originalValue: '0.5em',
      anchorBoxes: [],
      sourceRevision: initial.workspace.sourceRevision,
      presentation: 'inline-function-argument'
    })
    expect(harness.state.current.mode).toBe('split')
    expect(harness.state.current.activeEditingSurface).toBe('document')
    expect(harness.state.current.selectedSourceRange).toEqual(node.range)
    expect(harness.state.current.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('supports short positional values but rejects unsupported projections', async () => {
    const source = '#stack(42, ..items)[Body]'
    const initial = createInitialEditorState(source)
    const openSourceLensDraft = vi.fn<(draft: SourceLensDraft) => void>()
    const harness = await renderHarness({ initial, openSourceLensDraft })
    const positional = createArgumentNode(initial, {
      preview: '42',
      value: '42',
      kind: 'positional'
    })

    let positionalOutcome: ReturnType<DocumentNodeArgumentEditor['editArgument']> | undefined
    act(() => {
      positionalOutcome = harness.editor.current?.editArgument(positional)
    })
    expect(positionalOutcome).toEqual({ status: 'opened' })
    expect(openSourceLensDraft).toHaveBeenCalledOnce()

    let displayPreviewOutcome: ReturnType<
      DocumentNodeArgumentEditor['editArgument']
    > | undefined
    act(() => {
      displayPreviewOutcome = harness.editor.current?.editArgument({
        ...positional,
        preview: 'compact display preview'
      })
    })
    expect(displayPreviewOutcome).toEqual({ status: 'opened' })

    const spread = createArgumentNode(initial, {
      preview: '..items',
      value: 'items',
      kind: 'spread'
    })
    const long = {
      ...positional,
      preview: 'x'.repeat(33),
      argument: {
        ...positional.argument!,
        preview: 'x'.repeat(33),
        valuePreview: 'x'.repeat(33)
      }
    }
    expect(harness.editor.current?.editArgument(spread)).toEqual({ status: 'unavailable' })
    expect(harness.editor.current?.editArgument(long)).toEqual({ status: 'unavailable' })
    expect(openSourceLensDraft).toHaveBeenCalledTimes(2)
  })

  test('blocks transient editing and rejects stale source metadata', async () => {
    const source = '#stack(42)'
    const initial = createInitialEditorState(source)
    const node = createArgumentNode(initial, {
      preview: '42',
      value: '42',
      kind: 'positional'
    })
    const blocked = await renderHarness({
      initial,
      hasActiveSourceLens: () => true
    })
    expect(blocked.editor.current?.editArgument(node)).toEqual({ status: 'blocked' })

    act(() => root?.unmount())
    root = null
    runtime?.dispose()
    runtime = null

    const stale = await renderHarness({ initial })
    expect(stale.editor.current?.editArgument({
      ...node,
      sourceRevision: node.sourceRevision + 1
    })).toEqual({ status: 'stale' })
    expect(stale.editor.current?.editArgument({
      ...node,
      preview: '41',
      argument: { ...node.argument!, preview: '41' }
    })).toEqual({ status: 'stale' })
  })
})

async function renderHarness({
  initial,
  hasActiveSourceLens = () => false,
  beforeOpen = () => undefined,
  openSourceLensDraft = () => undefined
}: {
  initial: EditorState
  hasActiveSourceLens?: () => boolean
  beforeOpen?: () => void
  openSourceLensDraft?: (draft: SourceLensDraft) => void
}): Promise<{
  editor: { current: DocumentNodeArgumentEditor | null }
  state: { current: EditorState }
  setState: Dispatch<SetStateAction<EditorState>>
}> {
  runtime = new EditorSourceRuntime({ workspace: initial.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const editor = { current: null as DocumentNodeArgumentEditor | null }
  const state = { current: initial }
  let setState!: Dispatch<SetStateAction<EditorState>>

  function Harness(): null {
    const [current, update] = useState(initial)
    const currentRef = useRef(current)
    currentRef.current = current
    state.current = current
    setState = update
    editor.current = useDocumentNodeArgumentEditor({
      editorStateRef: currentRef,
      setEditorState: update,
      hasActiveSourceLens,
      sourceRepository: () => runtime!.repository,
      onBeforeOpen: beforeOpen,
      openSourceLensDraft
    })
    return null
  }

  await act(async () => root?.render(<Harness />))
  return { editor, state, setState }
}

function createArgumentNode(
  state: EditorState,
  input: {
    preview: string
    value: string
    kind: DocumentFunctionArgument['kind']
    name?: string
  }
): DocumentNode {
  const source = state.workspace.files[state.workspace.mainFilePath]!.contents
  const start = source.indexOf(input.preview)
  const valueStart = source.indexOf(input.value, start)
  const range = createRange(state, start, start + input.preview.length)
  const valueRange = createRange(state, valueStart, valueStart + input.value.length)
  return {
    id: `argument:${start}`,
    sourceRevision: state.workspace.sourceRevision,
    moveScope: 'arguments',
    kind: 'argument',
    preview: input.preview,
    argument: {
      kind: input.kind,
      ...(input.name ? { name: input.name } : {}),
      preview: input.preview,
      truncated: false,
      valuePreview: input.value,
      valueTruncated: false,
      range,
      valueRange
    },
    range,
    movable: false,
    duplicable: true,
    insertableBelow: false,
    children: []
  }
}

function createRange(state: EditorState, start: number, end: number): SourceRange {
  const source = state.workspace.files[state.workspace.mainFilePath]!.contents
  return createSourceRangeForSelection({
    source,
    mainFilePath: state.workspace.mainFilePath,
    selection: { start, end }
  })!
}
