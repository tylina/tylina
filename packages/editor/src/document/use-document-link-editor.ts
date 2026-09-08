import { useCallback, useEffect, useState } from 'react'
import type { RefObject } from 'react'
import type {
  LinkEditorInspection,
  LinkEditorModel,
  SourceCommandPlan,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { RenderedSelectionBox, TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  canDocumentInteractWithSourceRange,
  canResolveSelectedRenderedCaret,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

type LinkEditorApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'inspectLink'
  | 'prepareLinkEdit'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
>

export interface DocumentLinkEditorTarget {
  inspection: LinkEditorInspection
  boxes: RenderedSelectionBox[]
  workspace: WorkspaceState
  expectedSource: string
  expectedRevision: number
  inspectionKey: string
}

export function useDocumentLinkEditor({
  api,
  state,
  stateRef,
  repository,
  documentCommands
}: {
  api: LinkEditorApi | undefined
  state: EditorState
  stateRef: RefObject<EditorState>
  repository(): MonacoWorkspaceSourceRepository
  documentCommands: DocumentSourceCommands
}) {
  const [target, setTarget] = useState<DocumentLinkEditorTarget | null>(null)
  const inspectionKey = createLinkInspectionKey(state)

  useEffect(() => {
    setTarget(null)
    if (!api || !inspectionKey || !state.selectedSourceRange ||
        createLinkInspectionKey(stateRef.current) !== inspectionKey) return
    const range = state.selectedSourceRange
    const snapshot = repository().getSnapshot()
    const file = snapshot.files.get(range.filePath)
    if (
      snapshot.rootPath !== state.workspace.rootPath ||
      snapshot.sourceRevision !== state.workspace.sourceRevision ||
      !file
    ) return
    const expectedSource = file.text.getText()
    if (state.workspace.files[range.filePath]?.contents !== expectedSource) return
    const workspace = createWorkspaceProviderInput(state.workspace)
    let disposed = false

    void api.inspectLink({
      workspace,
      filePath: range.filePath,
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }).then(async (inspection) => {
      if (
        !inspection ||
        disposed ||
        createLinkInspectionKey(stateRef.current) !== inspectionKey
      ) return
      const boxes = await api.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: inspection.range.filePath,
        startOffset: inspection.range.start.offset,
        endOffset: inspection.range.end.offset
      })
      if (disposed || createLinkInspectionKey(stateRef.current) !== inspectionKey) return
      const currentSnapshot = repository().getSnapshot()
      if (
        disposed ||
        boxes.length === 0 ||
        createLinkInspectionKey(stateRef.current) !== inspectionKey ||
        currentSnapshot.rootPath !== workspace.rootPath ||
        currentSnapshot.revision !== snapshot.revision ||
        currentSnapshot.files.get(range.filePath)?.text.getText() !== expectedSource
      ) return
      setTarget({
        inspection,
        boxes,
        workspace,
        expectedSource,
        expectedRevision: snapshot.sourceRevision,
        inspectionKey
      })
    }).catch(() => undefined)

    return () => { disposed = true }
  }, [api, inspectionKey, repository, stateRef])

  const commit = useCallback(async (model: LinkEditorModel): Promise<boolean> => {
    if (!api || !target || !isTargetCurrent(target, stateRef.current, repository())) {
      return false
    }
    const range = target.inspection.range
    const plan = await api.prepareLinkEdit({
      workspace: target.workspace,
      filePath: range.filePath,
      startOffset: range.start.offset,
      endOffset: range.end.offset,
      model
    })
    if (!isTargetCurrent(target, stateRef.current, repository())) return false
    const commandPlan = createLinkSourceCommandPlan(plan, range.start.offset, range.end.offset)
    if (!commandPlan) return false
    const candidate = await validateDocumentSourceCommandCandidate({
      provider: api,
      workspace: target.workspace,
      filePath: range.filePath,
      expectedSource: target.expectedSource,
      plan: commandPlan
    })
    if (!candidate) return false
    if (!isTargetCurrent(target, stateRef.current, repository())) {
      return false
    }
    return documentCommands.applySourceCommandPlanAtCapturedRange({
      filePath: range.filePath,
      expectedSource: target.expectedSource,
      expectedRevision: target.expectedRevision,
      plan: commandPlan
    })?.status === 'applied'
  }, [api, documentCommands, repository, stateRef, target])

  return { target, commit }
}

function createLinkInspectionKey(state: EditorState): string | null {
  const range = state.selectedSourceRange
  if (
    !canResolveSelectedRenderedCaret(state) ||
    !range ||
    !canDocumentInteractWithSourceRange(state, range) ||
    state.selectedRenderedPositions.length === 0
  ) return null
  return [
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    state.workspace.renderGeneration,
    range.filePath,
    range.start.offset
  ].join(':')
}

function isTargetCurrent(
  target: DocumentLinkEditorTarget,
  state: EditorState,
  repository: MonacoWorkspaceSourceRepository
): boolean {
  if (createLinkInspectionKey(state) !== target.inspectionKey) return false
  const snapshot = repository.getSnapshot()
  return (
    snapshot.rootPath === target.workspace.rootPath &&
    snapshot.sourceRevision === target.expectedRevision &&
    snapshot.files.get(target.inspection.range.filePath)?.text.getText() === target.expectedSource
  )
}

function createLinkSourceCommandPlan(
  plan: Awaited<ReturnType<LinkEditorApi['prepareLinkEdit']>>,
  fallbackStart: number,
  fallbackEnd: number
): SourceCommandPlan | null {
  const start = plan.replaceStartOffset ?? fallbackStart
  const end = plan.replaceEndOffset ?? fallbackEnd
  const replacement = `${plan.replacement}${plan.trailingSeparator ?? ''}`
  const selection = start + (plan.selectionOffset ?? plan.replacement.length)
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    !Number.isInteger(selection) ||
    start < 0 ||
    end < start ||
    selection < start ||
    selection > start + replacement.length
  ) return null
  return {
    edits: [{ startOffset: start, endOffset: end, replacement }],
    selectionStartOffset: selection,
    selectionEndOffset: selection
  }
}
