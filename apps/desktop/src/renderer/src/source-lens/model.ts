import type {
  DocumentTarget,
  SourceEditPlan,
  SourceRange
} from '@tylina/document-intelligence'

import { createSourceRangeForSelection, createSourceSelectionForRange } from '../editor/state'
import type { EditorState, RenderedSelectionBox } from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'

export interface SourceLensDraft {
  sessionId?: number
  range: SourceRange
  value: string
  originalValue: string
  replacementPrefix?: string
  replacementSuffix?: string
  sourceEditPlan?: SourceEditPlan
  anchorBoxes: RenderedSelectionBox[]
  sourceRevision: number
  languageVersion?: number
  initialSelection?: SourceLensTextSelection
  triggerKind?:
    | 'inline-math'
    | 'code'
    | 'reference'
    | 'label'
    | 'invisible-source'
    | 'provider-coarse'
}

export interface SourceLensTextSelection {
  start: number
  end: number
}

export interface SourceLensHistoryRequest {
  id: number
  direction: 'undo' | 'redo'
}

export type SourceLensFinishDisposition =
  | 'commit'
  | 'cancel'
  | 'preview-and-wait'
  | 'wait'

export interface ClosedSourceLensCommitTarget {
  filePath: string
  offset: number
  sourceRevision: number
}

export type SourceLensBoundaryArrowKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
export type SourceLensEnterKeyIntent = 'commit' | 'insert-newline'

export interface SourceLensTriggerOptions {
  range?: SourceRange
}

const LABEL_TRIGGER_DRAFT_VALUE = ' <_>'
const LABEL_TRIGGER_DRAFT_SELECTION: SourceLensTextSelection = { start: 2, end: 3 }

export function shouldAutoTriggerSourceLensSuggest(
  triggerKind: SourceLensDraft['triggerKind'] | undefined
): boolean {
  return triggerKind === 'code' || triggerKind === 'reference'
}

export function shouldCancelSourceLensOnBackspace({
  key,
  value
}: {
  key: string
  value: string
}): boolean {
  return key === 'Backspace' && value.length === 0
}

export function shouldApplySourceLensExternalValue({
  modelValue,
  externalValue,
  lastLocalValue
}: {
  modelValue: string
  externalValue: string
  lastLocalValue: string | null
}): boolean {
  if (modelValue === externalValue) {
    return false
  }

  if (lastLocalValue !== null && modelValue === lastLocalValue) {
    return false
  }

  return true
}

export function shouldPublishSourceLensLocalValue({
  applyingExternalChange,
  modelValue,
  lastPublishedValue
}: {
  applyingExternalChange: boolean
  modelValue: string
  lastPublishedValue: string | null
}): boolean {
  return !applyingExternalChange && modelValue !== lastPublishedValue
}

export function canCommitSourceLensDraftValue({
  draft,
  hasSuccessfulPreviewDraft
}: {
  draft: SourceLensDraft | null
  hasSuccessfulPreviewDraft: boolean
}): boolean {
  if (!draft) {
    return false
  }

  return !hasSourceLensDraftChanged(draft) || hasSuccessfulPreviewDraft
}

export function hasSuccessfulSourceLensPreviewDraftForValue({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft | null
}): boolean {
  if (
    !hasSourceLensPreviewDraftForValue({ state, draft }) ||
    state.compileStatus !== 'success' ||
    state.preview.snapshot.sourceRevision !== state.workspace.sourceRevision + 1
  ) {
    return false
  }

  return true
}

export function hasSourceLensPreviewDraftForValue({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft | null
}): boolean {
  const patch = state.sourceLensPreview
  if (
    !draft ||
    !patch ||
    patch.filePath !== draft.range.filePath ||
    (draft.sessionId !== undefined && patch.sessionId !== draft.sessionId) ||
    !isSameSourceRange(patch.sourceRange, draft.range)
  ) {
    return false
  }

  const selection = createSourceSelectionForRange({
    source: patch.originalSource,
    mainFilePath: patch.filePath,
    selectedSourceRange: draft.range
  })
  if (!selection) {
    return false
  }

  const expectedDraftSource =
    patch.originalSource.slice(0, selection.start) +
    createSourceLensDraftReplacement(draft) +
    patch.originalSource.slice(selection.end)

  return patch.draftSource === expectedDraftSource
}

export function createSourceLensFinishDisposition({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft
}): SourceLensFinishDisposition {
  const hasPreviewDraft = hasSourceLensPreviewDraftForValue({ state, draft })
  if (canCommitSourceLensDraftValue({
    draft,
    hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraftForValue({
      state,
      draft
    })
  })) {
    return 'commit'
  }

  if (hasPreviewDraft && state.compileStatus === 'failed') {
    return 'cancel'
  }

  return hasPreviewDraft ? 'wait' : 'preview-and-wait'
}

export function createSourceLensDraftReplacement(draft: SourceLensDraft): string {
  return draft.sourceEditPlan?.replacement ?? createUnplannedSourceLensDraftReplacement(draft)
}

export function createUnplannedSourceLensDraftReplacement(draft: SourceLensDraft): string {
  return `${draft.replacementPrefix ?? ''}${draft.value}${draft.replacementSuffix ?? ''}`
}

export function sourceLensDraftRequiresEditPlan(draft: SourceLensDraft): boolean {
  return hasSourceLensDraftChanged(draft) && !draft.sourceEditPlan
}

export function createClosedSourceLensCommitTarget({
  draft,
  replacement,
  sourceRevision
}: {
  draft: SourceLensDraft
  replacement: string
  sourceRevision: number
}): ClosedSourceLensCommitTarget {
  return {
    filePath: draft.range.filePath,
    offset: draft.range.start.offset + replacement.length,
    sourceRevision
  }
}

export function matchesClosedSourceLensCommitTarget({
  commitTarget,
  sourceRevision,
  selectedSourceRange
}: {
  commitTarget: ClosedSourceLensCommitTarget | null
  sourceRevision: number
  selectedSourceRange: SourceRange | null
}): boolean {
  return Boolean(
    commitTarget &&
      selectedSourceRange &&
      isCollapsedSourceRange(selectedSourceRange) &&
      commitTarget.sourceRevision === sourceRevision &&
      commitTarget.filePath === selectedSourceRange.filePath &&
      commitTarget.offset === selectedSourceRange.start.offset
  )
}

export function shouldExitClosedSourceLensTarget({
  commitTarget,
  sourceRevision,
  selectedSourceRange,
  target
}: {
  commitTarget: ClosedSourceLensCommitTarget | null
  sourceRevision: number
  selectedSourceRange: SourceRange | null
  target: DocumentTarget | null
}): boolean {
  return (
    (target?.kind === 'invisibleSource' || target?.kind === 'providerCoarse') &&
    matchesClosedSourceLensCommitTarget({
      commitTarget,
      sourceRevision,
      selectedSourceRange
    })
  )
}

export function createSourceLensDraftSessionKey(draft: SourceLensDraft): string {
  if (draft.sessionId !== undefined) {
    return `source-lens-session-${draft.sessionId}`
  }

  return [
    draft.range.filePath,
    draft.range.start.offset,
    draft.range.end.offset,
    draft.sourceRevision,
    draft.triggerKind ?? 'manual',
    draft.originalValue,
    draft.replacementPrefix ?? '',
    draft.replacementSuffix ?? ''
  ].join('\u001f')
}

export function createSourceLensFirstLineNumber(draft: SourceLensDraft): number {
  return draft.range.start.line + countSourceLines(draft.replacementPrefix ?? '')
}

export function applySourceLensTextInput({
  value,
  selection,
  text
}: {
  value: string
  selection: SourceLensTextSelection
  text: string
}): { value: string; selection: SourceLensTextSelection } {
  const start = clampTextOffset(selection.start, value.length)
  const end = clampTextOffset(selection.end, value.length)
  const rangeStart = Math.min(start, end)
  const rangeEnd = Math.max(start, end)
  const nextValue = value.slice(0, rangeStart) + text + value.slice(rangeEnd)
  const nextOffset = rangeStart + text.length

  return {
    value: nextValue,
    selection: { start: nextOffset, end: nextOffset }
  }
}

export function createSourceLensEnterKeyIntent({
  key,
  altKey,
  ctrlKey,
  metaKey,
  shiftKey
}: {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}): SourceLensEnterKeyIntent | null {
  if (key !== 'Enter') {
    return null
  }

  if (!altKey && !ctrlKey && (metaKey || shiftKey)) {
    return 'insert-newline'
  }

  if (!altKey && !ctrlKey && !metaKey && !shiftKey) {
    return 'commit'
  }

  return null
}

export function shouldFinishSourceLensOnBoundaryArrow({
  value,
  selection,
  key
}: {
  value: string
  selection: SourceLensTextSelection
  key: SourceLensBoundaryArrowKey
}): boolean {
  const start = clampTextOffset(selection.start, value.length)
  const end = clampTextOffset(selection.end, value.length)
  if (start !== end) {
    return false
  }

  if (key === 'ArrowLeft') {
    return start === 0
  }

  if (key === 'ArrowRight') {
    return start === value.length
  }

  const beforeCaret = value.slice(0, start)
  const afterCaret = value.slice(end)
  return key === 'ArrowUp' ? !beforeCaret.includes('\n') : !afterCaret.includes('\n')
}

export function shouldRequestSourceLensBoundaryFinishAfterArrow({
  value,
  beforeSelection,
  afterSelection,
  key,
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
  suggestWidgetVisible
}: {
  value: string
  beforeSelection: SourceLensTextSelection
  afterSelection: SourceLensTextSelection
  key: SourceLensBoundaryArrowKey
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  suggestWidgetVisible: boolean
}): boolean {
  if (altKey || ctrlKey || metaKey || shiftKey || suggestWidgetVisible) {
    return false
  }

  const before = normalizeSourceLensTextSelection(beforeSelection, value.length)
  const after = normalizeSourceLensTextSelection(afterSelection, value.length)
  if (
    before.start !== before.end ||
    after.start !== after.end ||
    before.start !== after.start ||
    before.end !== after.end
  ) {
    return false
  }

  return shouldFinishSourceLensOnBoundaryArrow({
    value,
    selection: after,
    key
  })
}

export function createInlineMathTriggerSourceLensDraft(
  state: EditorState,
  options: SourceLensTriggerOptions = {}
): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '$$',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'inline-math',
    range: options.range
  })
}

export function createCodeTriggerSourceLensDraft(
  state: EditorState,
  options: SourceLensTriggerOptions = {}
): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '#',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'code',
    range: options.range
  })
}

export function createReferenceTriggerSourceLensDraft(
  state: EditorState,
  options: SourceLensTriggerOptions = {}
): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '@',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'reference',
    range: options.range
  })
}

export function createLabelTriggerSourceLensDraft(state: EditorState): SourceLensDraft | null {
  if (
    !isDocumentEditingSurfaceActive(state) ||
    state.compileStatus !== 'success' ||
    !state.selectedSourceRange
  ) {
    return null
  }

  if (!isCollapsedSourceRange(state.selectedSourceRange)) {
    return createSelectionLabelTriggerSourceLensDraft(state)
  }

  return null
}

export function createLabelAttachTargetSourceLensDraft(
  state: EditorState,
  target: DocumentTarget | null
): SourceLensDraft | null {
  if (!target || target.kind !== 'visibleStructure') {
    return null
  }

  return createTextCaretTriggerSourceLensDraft(state, {
    value: LABEL_TRIGGER_DRAFT_VALUE,
    originalValue: LABEL_TRIGGER_DRAFT_VALUE,
    initialSelection: LABEL_TRIGGER_DRAFT_SELECTION,
    triggerKind: 'label'
  })
}

export function createInvisibleSourceTargetSourceLensDraft(
  state: EditorState
): SourceLensDraft | null {
  if (
    !isDocumentEditingSurfaceActive(state) ||
    state.compileStatus !== 'success' ||
    !state.documentInvisibleSourceTarget ||
    state.documentInvisibleSourceTarget.anchorBoxes.length === 0
  ) {
    return null
  }

  const target = state.documentInvisibleSourceTarget
  const source = state.workspace.files[target.range.filePath]?.contents
  if (source === undefined) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: target.range.filePath,
    selectedSourceRange: target.range
  })
  if (!selection || selection.start === selection.end) {
    return null
  }

  const editable = createBlockSourceLensEditableValue(source.slice(selection.start, selection.end))
  return {
    range: target.range,
    value: editable.value,
    originalValue: editable.value,
    ...(editable.replacementPrefix ? { replacementPrefix: editable.replacementPrefix } : {}),
    ...(editable.replacementSuffix ? { replacementSuffix: editable.replacementSuffix } : {}),
    anchorBoxes: target.anchorBoxes.map((box) => ({ ...box })),
    sourceRevision: state.workspace.sourceRevision,
    triggerKind: 'invisible-source'
  }
}

export function createProviderCoarseTargetSourceLensDraft(
  state: EditorState
): SourceLensDraft | null {
  if (
    !isDocumentEditingSurfaceActive(state) ||
    state.compileStatus !== 'success' ||
    !state.documentProviderCoarseTarget
  ) {
    return null
  }

  const target = state.documentProviderCoarseTarget
  const anchorBoxes =
    state.selectedRenderedSelectionBoxes.length > 0
      ? state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
      : target.anchorBoxes.map((box) => ({ ...box }))
  if (anchorBoxes.length === 0) {
    return null
  }

  const source = state.workspace.files[target.range.filePath]?.contents
  if (source === undefined) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: target.range.filePath,
    selectedSourceRange: target.range
  })
  if (!selection || selection.start === selection.end) {
    return null
  }

  const editable = createBlockSourceLensEditableValue(source.slice(selection.start, selection.end))
  return {
    range: target.range,
    value: editable.value,
    originalValue: editable.value,
    ...(editable.replacementPrefix ? { replacementPrefix: editable.replacementPrefix } : {}),
    ...(editable.replacementSuffix ? { replacementSuffix: editable.replacementSuffix } : {}),
    anchorBoxes,
    sourceRevision: state.workspace.sourceRevision,
    triggerKind: 'provider-coarse'
  }
}

export function createDocumentTargetSourceLensDraft(state: EditorState): SourceLensDraft | null {
  return (
    createInvisibleSourceTargetSourceLensDraft(state) ??
    createProviderCoarseTargetSourceLensDraft(state)
  )
}

export function shouldUseDocumentTargetSourceLensExitMove(
  triggerKind: SourceLensDraft['triggerKind'] | undefined
): boolean {
  return triggerKind === 'invisible-source' || triggerKind === 'provider-coarse'
}

function createBlockSourceLensEditableValue(sourceText: string): {
  value: string
  replacementPrefix: string
  replacementSuffix: string
} {
  const trailingLineBreakMatch = sourceText.match(/(?:\r\n|\n|\r)+$/u)
  const replacementSuffix = trailingLineBreakMatch?.[0] ?? ''
  return {
    value: replacementSuffix
      ? sourceText.slice(0, sourceText.length - replacementSuffix.length)
      : sourceText,
    replacementPrefix: '',
    replacementSuffix
  }
}

function countSourceLines(source: string): number {
  let lineCount = 1
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') {
      lineCount += 1
      continue
    }
    if (source[index] === '\r') {
      lineCount += 1
      if (source[index + 1] === '\n') {
        index += 1
      }
    }
  }
  return lineCount
}

function createTextCaretTriggerSourceLensDraft(
  state: EditorState,
  {
    value,
    originalValue = '',
    replacementPrefix,
    replacementSuffix,
    initialSelection,
    triggerKind,
    range
  }: {
    value: string
    originalValue?: string
    replacementPrefix?: string
    replacementSuffix?: string
    initialSelection: SourceLensTextSelection
    triggerKind: NonNullable<SourceLensDraft['triggerKind']>
    range?: SourceRange
  }
): SourceLensDraft | null {
  const replacementRange = range ?? state.selectedSourceRange
  if (
    !isDocumentEditingSurfaceActive(state) ||
    state.compileStatus !== 'success' ||
    !replacementRange ||
    !isCollapsedSourceRange(replacementRange)
  ) {
    return null
  }

  const caretPosition = state.selectedRenderedPositions.find(
    (position) => position.kind === 'text'
  )
  if (!caretPosition) {
    return null
  }

  return {
    range: replacementRange,
    value,
    originalValue,
    ...(replacementPrefix ? { replacementPrefix } : {}),
    ...(replacementSuffix ? { replacementSuffix } : {}),
    anchorBoxes: [
      {
        pageIndex: caretPosition.pageIndex,
        x: caretPosition.x,
        y: caretPosition.y,
        width: 2,
        height: caretPosition.height
      }
    ],
    sourceRevision: state.workspace.sourceRevision,
    initialSelection,
    triggerKind
  }
}

function isCollapsedSourceRange(range: SourceRange): boolean {
  return range.start.offset === range.end.offset
}

function hasSourceLensDraftChanged(draft: SourceLensDraft): boolean {
  return draft.value !== draft.originalValue
}

function isDocumentEditingSurfaceActive(state: EditorState): boolean {
  return (
    state.mode === 'document' ||
    (state.mode === 'split' && state.activeEditingSurface === 'document')
  )
}

function createSelectionLabelTriggerSourceLensDraft(
  state: EditorState
): SourceLensDraft | null {
  if (!state.selectedSourceRange || state.selectedRenderedSelectionBoxes.length === 0) {
    return null
  }

  const insertionOffset = Math.max(
    state.selectedSourceRange.start.offset,
    state.selectedSourceRange.end.offset
  )
  const range = createSourceRangeForSelection({
    source: state.workspace.files[state.selectedSourceRange.filePath]?.contents ?? '',
    mainFilePath: state.selectedSourceRange.filePath,
    selection: { start: insertionOffset, end: insertionOffset }
  })
  if (!range) {
    return null
  }

  return {
    range,
    value: LABEL_TRIGGER_DRAFT_VALUE,
    originalValue: LABEL_TRIGGER_DRAFT_VALUE,
    anchorBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
    sourceRevision: state.workspace.sourceRevision,
    initialSelection: LABEL_TRIGGER_DRAFT_SELECTION,
    triggerKind: 'label'
  }
}

function normalizeSourceLensTextSelection(
  selection: SourceLensTextSelection,
  length: number
): SourceLensTextSelection {
  const start = clampTextOffset(selection.start, length)
  const end = clampTextOffset(selection.end, length)
  return {
    start: Math.min(start, end),
    end: Math.max(start, end)
  }
}

function clampTextOffset(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length))
}
