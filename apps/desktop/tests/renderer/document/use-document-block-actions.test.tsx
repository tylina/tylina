// @vitest-environment happy-dom

import { act, useRef, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type {
  DocumentNode,
  SourceCommandKind,
  SourceCommandPlan
} from '@tylina/document-intelligence'

import { useDocumentBlockActions } from '../../../../../packages/editor/src/document/use-document-block-actions'
import type { DocumentContextChromeTarget } from '../../../../../packages/editor/src/document/use-document-context-chrome'
import { createInitialEditorState, type EditorState } from '../../../../../packages/editor/src/editor/state'
import type { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import type { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import type { QuickInsertInvocation } from '../../../../../packages/editor/src/quick-insert/model'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'
import type { PrepareSourceCommandRequest } from '@tylina/editor-host/document-intelligence'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('useDocumentBlockActions', () => {
  test('routes copy, source editing, cut and delete through the exact captured block', async () => {
    const harness = await renderActions()
    harness.prepareSourceCommand.mockResolvedValue({
      edits: [{ startOffset: 0, endOffset: 9, replacement: '' }],
      selectionStartOffset: 0,
      selectionEndOffset: 0
    })

    act(() => harness.actions.current!.onAction('copy', harness.target))
    expect(harness.copyText).toHaveBeenCalledWith('Paragraph')

    act(() => harness.actions.current!.onAction('editSource', harness.target))
    expect(harness.selectBlockTarget).toHaveBeenCalledWith(harness.target)
    expect(harness.openSourceLensDraft).toHaveBeenCalledWith(expect.objectContaining({
      range: harness.target.context.range,
      value: 'Paragraph',
      originalValue: 'Paragraph',
      sourceRevision: 1
    }))
    expect(harness.selectBlockTarget.mock.invocationCallOrder[0])
      .toBeLessThan(harness.openSourceLensDraft.mock.invocationCallOrder[0])

    await act(async () => {
      harness.actions.current!.onAction('cut', harness.target)
      await Promise.resolve()
    })
    expect(harness.copyText).toHaveBeenLastCalledWith('Paragraph')
    expect(harness.prepareSourceCommand).toHaveBeenLastCalledWith({
      source: 'Paragraph',
      startOffset: 0,
      endOffset: 9,
      command: 'deleteBlock'
    })
    expect(harness.applyCaptured).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: '/workspace/main.typ',
      expectedRevision: 1,
      usePlaceholderAnchor: true,
      plan: {
        edits: [{ startOffset: 0, endOffset: 9, replacement: '' }],
        selectionStartOffset: 0,
        selectionEndOffset: 0
      }
    }))

    await act(async () => {
      harness.actions.current!.onAction('delete', harness.target)
      await Promise.resolve()
    })
    expect(harness.applyCaptured).toHaveBeenCalledTimes(2)
  })

  test('rejects every action after the captured artifact becomes stale', async () => {
    const harness = await renderActions({ sourceRevision: 2 })

    act(() => harness.actions.current!.onAction('copy', harness.target))
    act(() => harness.actions.current!.onAction('delete', harness.target))
    act(() => harness.actions.current!.onCommand('setHeading1', harness.target))

    expect(harness.copyText).not.toHaveBeenCalled()
    expect(harness.applyCaptured).not.toHaveBeenCalled()
    expect(harness.prepareSourceCommand).not.toHaveBeenCalled()
  })

  test('rejects a block command whose whole-workspace candidate is invalid', async () => {
    const harness = await renderActions()
    harness.prepareSourceCommand.mockResolvedValue({
      edits: [{ startOffset: 0, endOffset: 9, replacement: '' }],
      selectionStartOffset: 0,
      selectionEndOffset: 0
    })
    harness.validateWorkspace.mockResolvedValue({ valid: false })

    await act(async () => {
      harness.actions.current!.onAction('delete', harness.target)
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })

    expect(harness.validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/workspace/main.typ': expect.objectContaining({ contents: '' })
        })
      })
    })
    expect(harness.applyCaptured).not.toHaveBeenCalled()
  })

  test('waits for the inserted blank paragraph mapping before opening Quick Insert', async () => {
    const harness = await renderActions()
    harness.prepareSourceCommand.mockResolvedValue({
      edits: [{ startOffset: 9, endOffset: 9, replacement: '\n\n' }],
      selectionStartOffset: 11,
      selectionEndOffset: 11
    })
    harness.applyCaptured.mockReturnValue({
      status: 'applied',
      snapshot: { revision: 2, sourceRevision: 2 }
    })

    await act(async () => {
      harness.actions.current!.onAction('insertBelow', harness.target)
      await Promise.resolve()
    })
    expect(harness.prepareSourceCommand).toHaveBeenCalledWith({
      source: 'Paragraph',
      startOffset: 0,
      endOffset: 9,
      command: 'insertParagraphBelow'
    })
    expect(harness.applyCaptured).toHaveBeenCalledWith(expect.objectContaining({
      expectedRevision: 1,
      usePlaceholderAnchor: true
    }))
    expect(harness.requestQuickInsert).not.toHaveBeenCalled()

    harness.snapshot.revision = 2
    harness.snapshot.source = 'Paragraph\n\n'
    await harness.render(createState({
      source: 'Paragraph\n\n',
      sourceRevision: 2,
      selectedOffset: 11,
      hasRenderedPosition: true
    }))
    expect(harness.requestQuickInsert).toHaveBeenCalledWith('blank-line')
  })

  test('duplicates the exact provider node below without deriving source separators', async () => {
    const harness = await renderActions()
    const node = createNode(harness.target.context.range)
    harness.documentNodes.mockResolvedValue([{
      ...createNode({
        ...node.range,
        start: { ...node.range.start, offset: 20 },
        end: { ...node.range.end, offset: 30 }
      }),
      children: [node]
    }])

    await act(async () => {
      harness.actions.current!.onAction('duplicateBelow', harness.target)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(harness.documentNodes).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ sourceRevision: 1 }),
      filePath: '/workspace/main.typ'
    })
    expect(harness.duplicateNodeBelow).toHaveBeenCalledWith({
      filePath: '/workspace/main.typ',
      sourceRevision: 1,
      range: harness.target.context.range,
      nodeId: node.id
    })
  })
})

async function renderActions({ sourceRevision = 1 } = {}) {
  const snapshot = { revision: sourceRevision, source: 'Paragraph' }
  const repository = {
    getSnapshot: () => ({
      revision: snapshot.revision, sourceRevision: snapshot.revision,
      files: new Map([['/workspace/main.typ', {
        text: { getText: () => snapshot.source }
      }]])
    })
  } as unknown as MonacoWorkspaceSourceRepository
  const applyCaptured = vi.fn().mockReturnValue(null)
  const documentCommands = {
    applySourceCommandPlanAtCapturedRange: applyCaptured
  } as unknown as DocumentSourceCommands
  const prepareSourceCommand = vi.fn<(
    request: PrepareSourceCommandRequest
  ) => Promise<SourceCommandPlan | null>>()
  const validateWorkspace = vi.fn(async () => ({ valid: true }))
  const documentNodes = vi.fn<() => Promise<DocumentNode[]>>(async () => [])
  const duplicateNodeBelow = vi.fn(async () => ({ status: 'applied' as const }))
  const copyText = vi.fn<(text: string) => void>()
  const openSourceLensDraft = vi.fn<(draft: SourceLensDraft) => void>()
  const selectBlockTarget = vi.fn<(target: DocumentContextChromeTarget) => void>()
  const requestQuickInsert = vi.fn<(invocation: QuickInsertInvocation) => void>()
  const clearHover = vi.fn<() => void>()
  const executeCurrentCommand = vi.fn<(command: SourceCommandKind) => void>()
  const actions: RefObject<ReturnType<typeof useDocumentBlockActions> | null> = { current: null }
  const target = createTarget()

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const render = async (state: EditorState): Promise<void> => {
    await act(async () => {
      root?.render(
        <Harness
          state={state}
          actions={actions}
          repository={repository}
          documentCommands={documentCommands}
          prepareSourceCommand={prepareSourceCommand}
          validateWorkspace={validateWorkspace}
          documentNodes={documentNodes}
          duplicateNodeBelow={duplicateNodeBelow}
          copyText={copyText}
          openSourceLensDraft={openSourceLensDraft}
          selectBlockTarget={selectBlockTarget}
          requestQuickInsert={requestQuickInsert}
          clearHover={clearHover}
          executeCurrentCommand={executeCurrentCommand}
        />
      )
    })
  }
  await render(createState({ sourceRevision }))
  return {
    actions,
    target,
    snapshot,
    applyCaptured,
    prepareSourceCommand,
    validateWorkspace,
    documentNodes,
    duplicateNodeBelow,
    copyText,
    openSourceLensDraft,
    selectBlockTarget,
    requestQuickInsert,
    render
  }
}

function Harness({
  state,
  actions,
  repository,
  documentCommands,
  prepareSourceCommand,
  validateWorkspace,
  documentNodes,
  duplicateNodeBelow,
  copyText,
  openSourceLensDraft,
  selectBlockTarget,
  requestQuickInsert,
  clearHover,
  executeCurrentCommand
}: {
  state: EditorState
  actions: RefObject<ReturnType<typeof useDocumentBlockActions> | null>
  repository: MonacoWorkspaceSourceRepository
  documentCommands: DocumentSourceCommands
  prepareSourceCommand(request: PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
  validateWorkspace: NonNullable<Parameters<typeof useDocumentBlockActions>[0]['api']>['validateWorkspace']
  documentNodes(): Promise<DocumentNode[]>
  duplicateNodeBelow: Parameters<typeof useDocumentBlockActions>[0]['duplicateNodeBelow']
  copyText(text: string): void
  openSourceLensDraft(draft: SourceLensDraft): void
  selectBlockTarget(target: DocumentContextChromeTarget): void
  requestQuickInsert(invocation: QuickInsertInvocation): void
  clearHover(): void
  executeCurrentCommand(command: SourceCommandKind): void
}) {
  const stateRef = useRef(state)
  stateRef.current = state
  actions.current = useDocumentBlockActions({
    api: { prepareSourceCommand, validateWorkspace, documentNodes },
    state,
    stateRef,
    sourceRepository: () => repository,
    documentCommands: () => documentCommands,
    clearHover,
    executeCurrentCommand,
    openSourceLensDraft,
    selectBlockTarget,
    copyText,
    duplicateNodeBelow,
    requestQuickInsert
  })
  return null
}

function createNode(range: DocumentContextChromeTarget['context']['range']): DocumentNode {
  return {
    id: `paragraph:${range.start.offset}:${range.end.offset}`,
    sourceRevision: 1,
    moveScope: 'markup',
    kind: 'paragraph',
    preview: 'Paragraph',
    range,
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}

function createState({
  source = 'Paragraph',
  sourceRevision = 1,
  selectedOffset,
  hasRenderedPosition = false
}: {
  source?: string
  sourceRevision?: number
  selectedOffset?: number
  hasRenderedPosition?: boolean
} = {}): EditorState {
  const initial = createInitialEditorState(source)
  const filePath = '/workspace/main.typ'
  return {
    ...initial,
    workspace: {
      ...initial.workspace,
      rootPath: '/workspace',
      mainFilePath: filePath,
      sourceRevision,
      renderGeneration: 1,
      files: { [filePath]: { path: filePath, contents: source } }
    },
    selectedSourceRange: selectedOffset === undefined ? initial.selectedSourceRange : {
      filePath,
      start: { path: filePath, offset: selectedOffset, line: 1, column: 0 },
      end: { path: filePath, offset: selectedOffset, line: 1, column: 0 }
    },
    selectedRenderedPositions: hasRenderedPosition
      ? [{ pageIndex: 0, x: 20, y: 30, height: 12, kind: 'text' }]
      : []
  }
}

function createTarget(): DocumentContextChromeTarget {
  const filePath = '/workspace/main.typ'
  const range = {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: 9, line: 0, column: 9 }
  }
  return {
    activation: 'caret',
    context: { kind: 'paragraph', range, styles: [] },
    triggerRange: range,
    sourceRevision: 1,
    renderGeneration: 1,
    boxes: [{ pageIndex: 0, x: 20, y: 30, width: 50, height: 12 }]
  }
}
