import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type {
  DocumentNode,
  SourceCommandKind
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { DocumentBlockContextAction } from './context-chrome'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import type { EditorState } from '../editor/state'
import { createSourceSelectionForRange } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { executeSourceCommandAtRange } from '../editor/source-command'
import type { QuickInsertInvocation } from '../quick-insert/model'
import type { SourceLensDraft } from '../source-lens/model'
import type {
  DocumentNodeDuplicateRequest,
  DocumentNodeMoveOutcome
} from '../workspace/use-document-nodes-controller'

interface PendingQuickInsert {
  sourceRevision: number
  filePath: string
  offset: number
}

export function useDocumentBlockActions({
  api,
  state,
  stateRef,
  sourceRepository,
  documentCommands,
  clearHover,
  executeCurrentCommand,
  selectBlockTarget,
  openSourceLensDraft,
  copyText,
  duplicateNodeBelow,
  requestQuickInsert
}: {
  api: Pick<
    TylinaApi['documentIntelligence'],
    'documentNodes' | 'prepareSourceCommand' | 'validateWorkspace'
  > | undefined
  state: EditorState
  stateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
  documentCommands(): DocumentSourceCommands
  clearHover(): void
  executeCurrentCommand(command: SourceCommandKind): void
  selectBlockTarget(target: DocumentContextChromeTarget): void
  openSourceLensDraft(draft: SourceLensDraft): void
  copyText(text: string): void
  duplicateNodeBelow(request: DocumentNodeDuplicateRequest): Promise<DocumentNodeMoveOutcome>
  requestQuickInsert(invocation: QuickInsertInvocation): void
}) {
  const pendingQuickInsertRef = useRef<PendingQuickInsert | null>(null)

  const onCommand = useCallback((
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ): void => {
    clearHover()
    if (!target) {
      executeCurrentCommand(command)
      return
    }
    if (!captureBlockTarget({ target, state: stateRef.current, sourceRepository })) return
    void executeSourceCommandAtRange({
      api,
      command,
      range: target.context.range,
      state: stateRef.current,
      repository: sourceRepository(),
      documentCommands: documentCommands()
    })
  }, [
    api,
    clearHover,
    documentCommands,
    executeCurrentCommand,
    sourceRepository,
    stateRef
  ])

  const onAction = useCallback((
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ): void => {
    const captured = captureBlockTarget({
      target,
      state: stateRef.current,
      sourceRepository
    })
    if (!captured) return

    if (action === 'editSource') {
      clearHover()
      selectBlockTarget(target)
      openSourceLensDraft({
        range: target.context.range,
        value: captured.text,
        originalValue: captured.text,
        anchorBoxes: target.boxes.map((box) => ({ ...box })),
        sourceRevision: target.sourceRevision,
        languageVersion: 1
      })
      return
    }
    if (action === 'copy') {
      copyText(captured.text)
      return
    }
    if (action === 'duplicateBelow') {
      clearHover()
      void duplicateBlockTarget({
        api,
        target,
        stateRef,
        duplicateNodeBelow
      })
      return
    }
    if (action === 'cut') copyText(captured.text)

    clearHover()
    if (action === 'insertBelow') {
      void applyBlockCommand({
        api,
        target,
        captured,
        documentCommands: documentCommands(),
        command: 'insertParagraphBelow',
        pendingQuickInsertRef
      })
      return
    }
    void applyBlockCommand({
      api,
      target,
      captured,
      documentCommands: documentCommands(),
      command: 'deleteBlock'
    })
  }, [
    api,
    clearHover,
    copyText,
    documentCommands,
    duplicateNodeBelow,
    openSourceLensDraft,
    selectBlockTarget,
    sourceRepository,
    stateRef
  ])

  useEffect(() => {
    const pending = pendingQuickInsertRef.current
    if (!pending) return
    const range = state.selectedSourceRange
    if (
      state.workspace.sourceRevision !== pending.sourceRevision ||
      !range ||
      range.filePath !== pending.filePath ||
      range.start.offset !== pending.offset ||
      range.end.offset !== pending.offset
    ) {
      if (state.workspace.sourceRevision >= pending.sourceRevision) {
        pendingQuickInsertRef.current = null
      }
      return
    }
    if (state.compileStatus === 'failed') {
      pendingQuickInsertRef.current = null
      return
    }
    if (state.selectedRenderedPositions.length === 0) return
    pendingQuickInsertRef.current = null
    requestQuickInsert('blank-line')
  }, [
    requestQuickInsert,
    state.compileStatus,
    state.selectedRenderedPositions.length,
    state.selectedSourceRange,
    state.workspace.sourceRevision
  ])

  return { onCommand, onAction }
}

async function duplicateBlockTarget({
  api,
  target,
  stateRef,
  duplicateNodeBelow
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'documentNodes'> | undefined
  target: DocumentContextChromeTarget
  stateRef: RefObject<EditorState>
  duplicateNodeBelow(request: DocumentNodeDuplicateRequest): Promise<DocumentNodeMoveOutcome>
}): Promise<void> {
  if (!api) return
  const workspace = stateRef.current.workspace
  const nodes = await api.documentNodes({
    workspace,
    filePath: target.context.range.filePath
  })
  const current = stateRef.current
  if (
    current.workspace.sourceRevision !== target.sourceRevision ||
    current.workspace.rootPath !== workspace.rootPath
  ) return
  const node = findExactDuplicableNode(nodes, target.context.range)
  if (!node) return
  await duplicateNodeBelow({
    filePath: node.range.filePath,
    sourceRevision: target.sourceRevision,
    range: node.range,
    nodeId: node.id
  })
}

function findExactDuplicableNode(
  nodes: DocumentNode[],
  range: DocumentContextChromeTarget['context']['range']
): DocumentNode | null {
  for (const node of nodes) {
    if (
      node.duplicable &&
      node.range.filePath === range.filePath &&
      node.range.start.offset === range.start.offset &&
      node.range.end.offset === range.end.offset
    ) return node
    const descendant = findExactDuplicableNode(node.children, range)
    if (descendant) return descendant
  }
  return null
}

function captureBlockTarget({
  target,
  state,
  sourceRepository
}: {
  target: DocumentContextChromeTarget
  state: EditorState
  sourceRepository(): MonacoWorkspaceSourceRepository
}) {
  if (
    state.activeEditingSurface !== 'document' ||
    !(state.mode === 'document' || state.mode === 'split') ||
    state.workspace.sourceRevision !== target.sourceRevision ||
    state.workspace.renderGeneration !== target.renderGeneration
  ) return null
  const snapshot = sourceRepository().getSnapshot()
  const filePath = target.context.range.filePath
  const source = snapshot.files.get(filePath)?.text.getText()
  if (snapshot.sourceRevision !== target.sourceRevision || source === undefined) return null
  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: filePath,
    selectedSourceRange: target.context.range
  })
  if (!selection || selection.start === selection.end) return null
  return {
    filePath,
    source,
    workspace: state.workspace,
    selection,
    text: source.slice(selection.start, selection.end)
  }
}

async function applyBlockCommand({
  api,
  target,
  captured,
  documentCommands,
  command,
  pendingQuickInsertRef
}: {
  api: Pick<
    TylinaApi['documentIntelligence'],
    'prepareSourceCommand' | 'validateWorkspace'
  > | undefined
  target: DocumentContextChromeTarget
  captured: NonNullable<ReturnType<typeof captureBlockTarget>>
  documentCommands: DocumentSourceCommands
  command: 'deleteBlock' | 'insertParagraphBelow'
  pendingQuickInsertRef?: RefObject<PendingQuickInsert | null>
}): Promise<void> {
  if (!api) return
  const plan = await api.prepareSourceCommand({
    source: captured.source,
    startOffset: captured.selection.start,
    endOffset: captured.selection.end,
    command
  })
  if (!plan) return
  const candidate = await validateDocumentSourceCommandCandidate({
    provider: api,
    workspace: captured.workspace,
    filePath: captured.filePath,
    expectedSource: captured.source,
    plan
  })
  if (!candidate) return
  const result = documentCommands.applySourceCommandPlanAtCapturedRange({
    filePath: captured.filePath,
    expectedSource: captured.source,
    expectedRevision: target.sourceRevision,
    plan,
    usePlaceholderAnchor: true
  })
  if (result?.status !== 'applied') return
  if (!pendingQuickInsertRef) return
  pendingQuickInsertRef.current = {
    sourceRevision: result.snapshot.sourceRevision,
    filePath: captured.filePath,
    offset: plan.selectionStartOffset
  }
}
