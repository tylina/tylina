import { useCallback, useMemo, type MutableRefObject } from 'react'
import type {
  DocumentFunctionArgument,
  DocumentFunctionArgumentMutation,
  SourceCommandPlan,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import type { SourceLensDraft } from '../source-lens/model'

const MAX_INLINE_FUNCTION_ARGUMENT_CHARS = 32

export interface DocumentFunctionArgumentEditor {
  start(argument: DocumentFunctionArgument): boolean
  remove(argument: DocumentFunctionArgument): Promise<boolean>
  insertNamed(name: string, value: string): Promise<boolean>
}

export function useDocumentFunctionArgumentEditor({
  api,
  editorStateRef,
  documentCommandsRef,
  openSourceLensDraft,
  requestSourceLensFinish
}: {
  api: Pick<
    TylinaApi['documentIntelligence'],
    'prepareFunctionArgumentMutation' | 'validateWorkspace'
  > | undefined
  editorStateRef: MutableRefObject<EditorState>
  documentCommandsRef: MutableRefObject<DocumentSourceCommands | null>
  openSourceLensDraft(draft: SourceLensDraft): void
  requestSourceLensFinish(): void
}): DocumentFunctionArgumentEditor {
  const start = useCallback((argument: DocumentFunctionArgument) => {
    const draft = createDocumentFunctionArgumentDraft({
      state: editorStateRef.current,
      argument
    })
    if (!draft) return false
    openSourceLensDraft(draft)
    return true
  }, [editorStateRef, openSourceLensDraft])
  const prepareMutation = useCallback(async (
    mutation: DocumentFunctionArgumentMutation
  ): Promise<PreparedFunctionArgumentMutation | null> => {
    if (!api) return null
    const state = editorStateRef.current
    const ownerRange = functionCallOwnerRange(state)
    if (!ownerRange) return null
    const source = state.workspace.files[ownerRange.filePath]?.contents
    if (source === undefined) return null
    const sourceRevision = state.workspace.sourceRevision
    const workspace = createWorkspaceProviderInput(state.workspace)
    const plan = await api.prepareFunctionArgumentMutation({
      workspace,
      filePath: ownerRange.filePath,
      callStartOffset: ownerRange.start.offset,
      callEndOffset: ownerRange.end.offset,
      mutation
    })
    if (!plan || !sameOwnerSelection(editorStateRef.current, ownerRange, sourceRevision)) {
      return null
    }
    return { ownerRange, plan, source, sourceRevision, workspace }
  }, [api, editorStateRef])
  const remove = useCallback(async (argument: DocumentFunctionArgument) => {
    if (argument.kind !== 'named') return false
    const prepared = await prepareMutation({
      kind: 'remove',
      argumentStartOffset: argument.range.start.offset,
      argumentEndOffset: argument.range.end.offset
    })
    if (!prepared || !api) return false
    const candidate = await validateDocumentSourceCommandCandidate({
      provider: api,
      workspace: prepared.workspace,
      filePath: prepared.ownerRange.filePath,
      expectedSource: prepared.source,
      plan: prepared.plan
    })
    if (!candidate) return false
    const commands = documentCommandsRef.current
    if (
      !commands ||
      !sameOwnerSelection(
        editorStateRef.current,
        prepared.ownerRange,
        prepared.sourceRevision
      )
    ) return false
    return commands.applySourceCommandPlanAtCapturedRange({
      filePath: prepared.ownerRange.filePath,
      expectedSource: prepared.source,
      expectedRevision: prepared.sourceRevision,
      plan: prepared.plan,
      usePlaceholderAnchor: true
    })?.status === 'applied'
  }, [api, documentCommandsRef, editorStateRef, prepareMutation])
  const insertNamed = useCallback(async (name: string, value: string) => {
    const prepared = await prepareMutation({ kind: 'insertNamed', name, value })
    if (!prepared) return false
    const draft = createDocumentFunctionArgumentInsertionDraft({
      state: editorStateRef.current,
      ...prepared
    })
    if (!draft) return false
    openSourceLensDraft(draft)
    requestSourceLensFinish()
    return true
  }, [
    editorStateRef,
    openSourceLensDraft,
    prepareMutation,
    requestSourceLensFinish
  ])

  return useMemo(
    () => ({ start, remove, insertNamed }),
    [insertNamed, remove, start]
  )
}

interface PreparedFunctionArgumentMutation {
  ownerRange: SourceRange
  plan: SourceCommandPlan
  source: string
  sourceRevision: number
  workspace: WorkspaceState
}

export function createDocumentFunctionArgumentInsertionDraft({
  state,
  ownerRange,
  plan,
  source,
  sourceRevision
}: PreparedFunctionArgumentMutation & {
  state: EditorState
}): SourceLensDraft | null {
  if (!sameOwnerSelection(state, ownerRange, sourceRevision)) return null
  const originalValue = source.slice(
    ownerRange.start.offset,
    ownerRange.end.offset
  )
  const value = applySourceCommandPlanInsideRange({
    ownerRange,
    plan,
    source
  })
  if (!value || value === originalValue) return null

  return {
    range: ownerRange,
    ownerRange,
    value,
    originalValue,
    sourceEditPlan: { replacement: value },
    anchorBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
    sourceRevision,
    presentation: 'inline-function-argument'
  }
}

function applySourceCommandPlanInsideRange({
  ownerRange,
  plan,
  source
}: {
  ownerRange: SourceRange
  plan: SourceCommandPlan
  source: string
}): string | null {
  const rangeStart = ownerRange.start.offset
  const rangeEnd = ownerRange.end.offset
  if (
    rangeStart < 0 ||
    rangeEnd <= rangeStart ||
    rangeEnd > source.length ||
    plan.edits.length === 0
  ) return null

  const edits = [...plan.edits].sort(
    (left, right) => left.startOffset - right.startOffset
  )
  let previousEnd = rangeStart
  let previousStart = -1
  let lengthDelta = 0
  for (const edit of edits) {
    if (
      !Number.isInteger(edit.startOffset) ||
      !Number.isInteger(edit.endOffset) ||
      edit.startOffset < rangeStart ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > rangeEnd ||
      edit.startOffset < previousEnd ||
      edit.startOffset === previousStart
    ) return null
    previousStart = edit.startOffset
    previousEnd = edit.endOffset
    lengthDelta += edit.replacement.length - (
      edit.endOffset - edit.startOffset
    )
  }
  if (
    plan.selectionStartOffset !== rangeStart ||
    plan.selectionEndOffset !== rangeEnd + lengthDelta
  ) return null

  let value = source.slice(rangeStart, rangeEnd)
  for (const edit of edits.reverse()) {
    const start = edit.startOffset - rangeStart
    const end = edit.endOffset - rangeStart
    value = value.slice(0, start) + edit.replacement + value.slice(end)
  }
  return value
}

export function createDocumentFunctionArgumentDraft({
  state,
  argument,
  ownerRange: explicitOwnerRange,
  anchorBoxes: explicitAnchorBoxes
}: {
  state: EditorState
  argument: DocumentFunctionArgument
  ownerRange?: SourceRange
  anchorBoxes?: EditorState['selectedRenderedSelectionBoxes']
}): SourceLensDraft | null {
  const ownerRange = explicitOwnerRange ?? functionCallOwnerRange(state)
  const anchorBoxes = explicitAnchorBoxes ?? state.selectedRenderedSelectionBoxes
  const value = argument.valuePreview
  if (
    !isDocumentFunctionArgumentInlineEditable(argument) ||
    !ownerRange ||
    ownerRange.filePath !== argument.range.filePath ||
    ownerRange.filePath !== argument.valueRange.filePath ||
    ownerRange.start.offset > argument.range.start.offset ||
    argument.range.end.offset > ownerRange.end.offset ||
    ownerRange.start.offset > argument.valueRange.start.offset ||
    argument.valueRange.end.offset > ownerRange.end.offset
  ) return null

  const source = state.workspace.files[argument.valueRange.filePath]?.contents
  if (
    source === undefined ||
    source.slice(
      argument.valueRange.start.offset,
      argument.valueRange.end.offset
    ) !== value
  ) return null

  return {
    range: argument.valueRange,
    ownerRange,
    value,
    originalValue: value,
    anchorBoxes: anchorBoxes.map((box) => ({ ...box })),
    sourceRevision: state.workspace.sourceRevision,
    presentation: 'inline-function-argument'
  }
}

export function isDocumentFunctionArgumentInlineEditable(
  argument: DocumentFunctionArgument
): boolean {
  const value = argument.valuePreview
  return (
    (argument.kind === 'named' || argument.kind === 'positional') &&
    (argument.kind !== 'named' || Boolean(argument.name)) &&
    !argument.truncated &&
    !argument.valueTruncated &&
    value.length > 0 &&
    value.length <= MAX_INLINE_FUNCTION_ARGUMENT_CHARS &&
    !value.includes('\n')
  )
}

function functionCallOwnerRange(state: EditorState): SourceRange | null {
  const range = state.selectedSourceRange
  return (
    range &&
    range.start.offset < range.end.offset &&
    state.selectedRenderedSelectionBoxes.length > 0 &&
    !state.sourceLensPreview
  ) ? range : null
}

function sameOwnerSelection(
  state: EditorState,
  range: SourceRange,
  sourceRevision: number
): boolean {
  const current = state.selectedSourceRange
  return Boolean(
    current &&
    state.workspace.sourceRevision === sourceRevision &&
    current.filePath === range.filePath &&
    current.start.offset === range.start.offset &&
    current.end.offset === range.end.offset &&
    state.selectedRenderedSelectionBoxes.length > 0 &&
    !state.sourceLensPreview
  )
}
