import {
  applySourcePatchTransaction,
  createHistoryState,
  createRenderedHitForSnapshot,
  createWorkspaceState,
  redoHistoryTransaction,
  recordSuccessfulRender,
  undoHistoryTransaction,
  type HistoryState,
  type HistoryTransaction,
  type DocumentTarget,
  type DocumentTargetContext,
  type PagePoint,
  type RenderSnapshot,
  type RenderedHit,
  type RenderedPageMetadata,
  type SourcePosition,
  type SourceRange,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type {
  RenderedPosition,
  RenderedSvgPage
} from '../../shared/document-intelligence'
import {
  createSourceEditorDocument,
  type SourceEditorDocument
} from './source-editor-model'
import { typstSvgPageGapPt } from './preview-geometry'

export type Mode = 'document' | 'source' | 'split'
export type EditingSurface = 'document' | 'source'
export type CompileStatus =
  | 'scaffold'
  | 'first-render-pending'
  | 'first-render-failed'
  | 'idle'
  | 'compiling'
  | 'success'
  | 'failed'
export type PreviewKind = 'scaffold' | 'loading' | 'typst'

export const TYLINA_RENDERED_EVENT = 'tylina:rendered'
export const DEFAULT_MAIN_FILE_PATH = '/untitled/main.typ'
export const SOURCE_LENS_PREVIEW_DEBOUNCE_MS = 120
const SOURCE_LENS_EDGE_FLIP_RATIO = 0.75

export const initialSource = `= Tylina

English Typst preview sample.

中文预览样例，用来验证中英文混排。

== 列表

- 无序列表项
- Nested marker target
  - 子列表项

+ 有序列表项
+ Numbered target

== 结构对象

#rect(fill: blue)[test]

== 数学

Inline math $x + y$ continues with 中文 text.

$ x^2 + y^2 = z^2 $

== Figure and table

#figure(
  rect(width: 80pt, height: 28pt, fill: rgb("#dbeafe"))[Figure text],
  caption: [中英文 figure caption],
) <fig:rect>

#figure(
  table(
    columns: 3,
    [项目], [English], [数值],
    [A], [sample], [1],
    [B], [中文], [2],
  ),
  caption: [中英文 table caption],
) <tbl:demo>
`

const scaffoldPages: RenderedPageMetadata[] = [
  { pageIndex: 0, pageSize: { width: 595, height: 842 }, pageOffset: { x: 0, y: 0 } }
]
const DOCUMENT_TEXT_INPUT_HISTORY_GROUP = 'document-text-input'
const DOCUMENT_ANCHOR_PLACEHOLDER = '\u00A0'
const DOCUMENT_ANCHOR_PLACEHOLDER_FAILURE =
  'DocumentTarget placeholder anchor failed: resolver must identify a text span, visible structure selection, or invisible source target before using a placeholder.'

export interface PreviewState {
  kind: PreviewKind
  lines: string[]
  svgPages: RenderedSvgPage[]
  snapshot: RenderSnapshot
}

export interface IncrementalSvgRenderPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageOffset: {
    x: number
    y: number
  }
}

export interface IncrementalSvgRenderStateResult {
  sourceRevision: number
  pages: IncrementalSvgRenderPage[]
}

export interface EditorState {
  mode: Mode
  activeEditingSurface: EditingSurface
  source: string
  activeSourceFilePath: string
  workspace: WorkspaceState
  history: HistoryState
  pendingSourcePatch: PendingSourcePatch | null
  compileStatus: CompileStatus
  compileError: string | null
  selectedSourceRange: SourceRange | null
  selectionLadderStack: SourceRange[]
  documentStructureSelectionReturnTarget: DocumentStructureSelectionReturnTarget | null
  documentInvisibleSourceTarget: DocumentInvisibleSourceTarget | null
  documentProviderCoarseTarget: DocumentProviderCoarseTarget | null
  documentSelectionAnchorOffset: number | null
  documentSelectionFocusOffset: number | null
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  preview: PreviewState
}

export interface DocumentWhitespaceHint {
  kind: 'spaces' | 'blank-lines'
  count: number
  label: string
}

export interface PendingDocumentSourcePatch {
  kind?: 'document-draft'
  selectedSourceRange: SourceRange | null
  historyGroup?: string
}

export interface SourceLensPreviewPatch {
  kind: 'source-lens-preview'
  filePath: string
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalPreview: PreviewState
  originalRenderGeneration: number
  originalCompileStatus: CompileStatus
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
}

export interface DocumentCompositionPreviewPatch {
  kind: 'document-composition-preview'
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalPreview: PreviewState
  originalRenderGeneration: number
  originalCompileStatus: CompileStatus
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
}

export interface DocumentAnchorPreviewPatch {
  kind: 'document-anchor-preview'
  selectedSourceRange: SourceRange
  anchorSource: string
  historyGroup?: string
}

export type DocumentStructureSelectionOriginKind =
  | 'text-caret'
  | 'placeholder-anchor'
  | 'source-range'

export interface DocumentStructureSelectionReturnTarget {
  enteredByDirection: DocumentArrowDirection
  originRange: SourceRange
  originKind: DocumentStructureSelectionOriginKind
}

export interface DocumentInvisibleSourceTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
}

export interface DocumentProviderCoarseTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
}

function cloneSourceRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}

export type PendingSourcePatch =
  | PendingDocumentSourcePatch
  | SourceLensPreviewPatch
  | DocumentCompositionPreviewPatch
  | DocumentAnchorPreviewPatch

type CompileOnlyPreviewPatch =
  | SourceLensPreviewPatch
  | DocumentCompositionPreviewPatch
  | DocumentAnchorPreviewPatch

export interface TestModeSnapshot {
  activeMode: Mode
  activeEditingSurface: EditingSurface
  compileStatus: CompileStatus
  compileError: string | null
  previewKind: PreviewKind
  renderGeneration: number
  sourceRevision: number
  selectedSourceRange: SourceRange | null
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  mainFilePath: string
  pageMetadata: RenderedPageMetadata[]
}

export interface PageRect {
  left: number
  top: number
  width: number
  height: number
}

export interface PageOverlayPoint {
  leftPercent: number
  topPercent: number
}

export type SourceLensHorizontalPlacement = 'right' | 'left'
export type SourceLensVerticalPlacement = 'below' | 'above'

export interface SourceLensOverlayAnchor extends PageOverlayPoint {
  horizontalPlacement: SourceLensHorizontalPlacement
  verticalPlacement: SourceLensVerticalPlacement
}

export interface PageOverlayCaretBox {
  leftPercent: number
  topPercent: number
  heightPercent: number
}

export interface RenderedSelectionBox {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface PageOverlaySelectionBox {
  leftPercent: number
  topPercent: number
  widthPercent: number
  heightPercent: number
}

export interface SourceSelection {
  start: number
  end: number
}

export interface SourcePaneState {
  filePath: string
  document: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
}

export interface SourcePaneSelectionScrollMetrics {
  currentScrollTop: number
  clientHeight: number
  lineHeight: number
  paddingTop: number
  paddingBottom: number
}

export function createInitialEditorState(source = initialSource): EditorState {
  const workspace = createWorkspaceState({
    rootPath: '/untitled',
    mainFilePath: DEFAULT_MAIN_FILE_PATH,
    files: {
      [DEFAULT_MAIN_FILE_PATH]: source
    }
  })

  const rendered = createScaffoldPreview(workspace, source)

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    source,
    activeSourceFilePath: workspace.mainFilePath,
    workspace: rendered.workspace,
    history: createHistoryState(),
    pendingSourcePatch: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

export function createInitialEditorStateFromWorkspace(workspace: WorkspaceState): EditorState {
  const runtimeWorkspace = createRuntimeInitialWorkspace(workspace)
  const source =
    runtimeWorkspace.files[runtimeWorkspace.mainFilePath]?.contents ?? initialSource
  const rendered = createScaffoldPreview(runtimeWorkspace, source)

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    source,
    activeSourceFilePath: runtimeWorkspace.mainFilePath,
    workspace: rendered.workspace,
    history: createHistoryState(),
    pendingSourcePatch: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

export function createInitialLoadingEditorState(source = initialSource): EditorState {
  const workspace = createWorkspaceState({
    rootPath: '/untitled',
    mainFilePath: DEFAULT_MAIN_FILE_PATH,
    files: {
      [DEFAULT_MAIN_FILE_PATH]: source
    }
  })

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    source,
    activeSourceFilePath: workspace.mainFilePath,
    workspace,
    history: createHistoryState(),
    pendingSourcePatch: null,
    compileStatus: 'first-render-pending',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: createLoadingPreview(workspace)
  }
}

export function createInitialLoadingEditorStateFromWorkspace(
  workspace: WorkspaceState
): EditorState {
  const runtimeWorkspace = createRuntimeInitialWorkspace(workspace)
  const source =
    runtimeWorkspace.files[runtimeWorkspace.mainFilePath]?.contents ?? initialSource

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    source,
    activeSourceFilePath: runtimeWorkspace.mainFilePath,
    workspace: runtimeWorkspace,
    history: createHistoryState(),
    pendingSourcePatch: null,
    compileStatus: 'first-render-pending',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: createLoadingPreview(runtimeWorkspace)
  }
}

function createRuntimeInitialWorkspace(workspace: WorkspaceState): WorkspaceState {
  return {
    ...workspace,
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => [
        path,
        { path: file.path, contents: file.contents }
      ])
    ),
    resources: Object.fromEntries(
      Object.entries(workspace.resources).map(([path, resource]) => [
        path,
        { ...resource }
      ])
    ),
    sourceRevision: 0,
    renderGeneration: 0
  }
}

export function updateEditorSource(state: EditorState, source: string): EditorState {
  if (source === state.source) {
    return state
  }

  if (state.pendingSourcePatch) {
    return replacePendingSourceDraft(state, source)
  }

  return applyEditorSourcePatch(state, {
    source,
    selectedSourceRange: null
  })
}

export function updateEditorSourceFile(
  state: EditorState,
  filePath: string,
  source: string
): EditorState {
  if (filePath === state.workspace.mainFilePath) {
    return {
      ...updateEditorSource(state, source),
      activeSourceFilePath: filePath
    }
  }

  const currentSource = state.workspace.files[filePath]?.contents
  if (currentSource === undefined || currentSource === source) {
    return state
  }

  if (state.pendingSourcePatch) {
    return state
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: filePath,
      before: currentSource,
      after: source
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange: null
    }
  })

  return {
    ...applyEditorSourceResult(state, {
      source: workspace.files[workspace.mainFilePath]?.contents ?? state.source,
      workspace,
      history,
      selectedSourceRange: null
    }),
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath
  }
}

export function switchEditorWorkspaceMainFile(
  state: EditorState,
  filePath: string
): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || filePath === state.workspace.mainFilePath) {
    return state
  }

  if (state.pendingSourcePatch) {
    return state
  }

  const workspace: WorkspaceState = {
    ...state.workspace,
    mainFilePath: filePath
  }

  return {
    ...applyEditorSourceResult(state, {
      source: file.contents,
      workspace,
      history: state.history,
      selectedSourceRange: null
    }),
    activeSourceFilePath: filePath
  }
}

export function openEditorSourceFile(state: EditorState, filePath: string): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || state.pendingSourcePatch) {
    return state
  }

  return {
    ...state,
    mode: state.mode === 'document' ? 'split' : state.mode,
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentTextInput(state: EditorState, text: string): EditorState {
  if (!text) {
    return state
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const intent = createDocumentTextInputIntent(state.source, selection, text)
  return applyDocumentSourceReplacement(state, intent.replacement, intent.selection, {
    historyGroup: intent.historyGroup
  })
}

export function applyDocumentInsertLineBelow(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const insertionOffset = lineEndOffset(state.source, selection.end)
  return applyDocumentSourceReplacement(state, '\n', {
    start: insertionOffset,
    end: insertionOffset
  })
}

export type DocumentArrowDirection = 'left' | 'right' | 'up' | 'down'
export type DocumentMoveGranularity = 'character' | 'word'
export type DocumentDeletionDirection = 'backspace' | 'delete'

export type DocumentTargetMoveIntent =
  | {
      kind: 'text-caret'
      range: SourceRange
    }
  | {
      kind: 'visible-structure'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
    }
  | {
      kind: 'provider-coarse'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
    }
  | {
      kind: 'invisible-source'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
    }
  | {
      kind: 'placeholder-anchor'
      range: SourceRange
    }

export function createDocumentCaretMoveTargetRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): SourceRange | null {
  if (state.documentInvisibleSourceTarget && isDocumentEditingSurfaceActive(state)) {
    return createDocumentTargetBoundaryMoveRange(
      state,
      state.documentInvisibleSourceTarget.range,
      direction
    )
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return null
  }

  if (
    selection.start !== selection.end &&
    state.documentStructureSelectionReturnTarget &&
    isOppositeDocumentArrowDirection(
      direction,
      state.documentStructureSelectionReturnTarget.enteredByDirection
    )
  ) {
    return cloneSourceRange(state.documentStructureSelectionReturnTarget.originRange)
  }

  const offset = createDocumentCaretMoveOffset(
    state.source,
    selection,
    direction,
    granularity
  )

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset
  })
}

function createDocumentTargetBoundaryMoveRange(
  state: EditorState,
  range: SourceRange,
  direction: DocumentArrowDirection
): SourceRange | null {
  const selection = createSourceSelectionForRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: range
  })
  if (!selection) {
    return null
  }

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset:
      direction === 'left' || direction === 'up'
        ? previousSourceOffset(state.source, selection.start)
        : nextSourceOffset(state.source, selection.end)
  })
}

function isDocumentEditingSurfaceActive(state: EditorState): boolean {
  return (
    state.mode === 'document' ||
    (state.mode === 'split' && state.activeEditingSurface === 'document')
  )
}

export function createDocumentTargetMoveContext(
  state: EditorState,
  direction: DocumentArrowDirection
): DocumentTargetContext | undefined {
  const selection = createEditableDocumentSelection(state)
  const returnTarget = state.documentStructureSelectionReturnTarget
  if (!selection || selection.start === selection.end || !returnTarget) {
    return undefined
  }

  if (returnTarget.enteredByDirection !== direction) {
    return undefined
  }

  const originRange =
    returnTarget.originRange.filePath === state.workspace.mainFilePath
      ? returnTarget.originRange
      : null

  return {
    selectedStartOffset: selection.start,
    selectedEndOffset: selection.end,
    originStartOffset: originRange?.start.offset ?? null,
    originEndOffset: originRange?.end.offset ?? null,
    direction
  }
}

export function createDocumentTargetMoveIntent({
  candidateRange,
  direction,
  target
}: {
  candidateRange: SourceRange
  direction: DocumentArrowDirection
  target: DocumentTarget | null
}): DocumentTargetMoveIntent {
  if (!target) {
    return {
      kind: 'placeholder-anchor',
      range: candidateRange
    }
  }

  if (target.kind === 'text') {
    return {
      kind: 'text-caret',
      range: target.range
    }
  }

  if (target.kind === 'invisibleSource') {
    return {
      kind: 'invisible-source',
      range: target.range,
      returnRange: candidateRange,
      fromDirection: direction
    }
  }

  if (target.kind === 'providerCoarse') {
    return {
      kind: 'provider-coarse',
      range: target.range,
      returnRange: candidateRange,
      fromDirection: direction
    }
  }

  return {
    kind: 'visible-structure',
    range: target.range,
    returnRange: candidateRange,
    fromDirection: direction
  }
}

export function createDocumentTargetMoveWorkspace(state: EditorState): WorkspaceState {
  return isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
    ? state.workspace
    : createEditorCompileWorkspace(state)
}

export function createDocumentDeletionTargetProbeRange(
  state: EditorState,
  direction: DocumentDeletionDirection
): SourceRange | null {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start !== selection.end) {
    return null
  }

  if (direction === 'backspace') {
    if (selection.start === 0) {
      return null
    }

    return createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: previousSourceOffset(state.source, selection.start)
    })
  }

  if (selection.end === state.source.length) {
    return null
  }

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset: nextSourceOffset(state.source, selection.end)
  })
}

export function createDocumentDeletionTargetContext(
  state: EditorState,
  direction: DocumentDeletionDirection
): DocumentTargetContext | undefined {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start !== selection.end) {
    return undefined
  }

  return {
    selectedStartOffset: selection.start,
    selectedEndOffset: selection.end,
    originStartOffset: null,
    originEndOffset: null,
    direction: direction === 'backspace' ? 'left' : 'right',
    intent: 'delete'
  }
}

export function applyDocumentDeletionTargetResolution(
  state: EditorState,
  direction: DocumentDeletionDirection,
  target: DocumentTarget | null
): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (
    !selection ||
    selection.start !== selection.end ||
    !target ||
    target.kind === 'text' ||
    isDocumentDeletingHorizontalWhitespace(state, selection, direction)
  ) {
    return direction === 'backspace' ? applyDocumentBackspace(state) : applyDocumentDelete(state)
  }

  const selectedSourceRange =
    state.selectedSourceRange ??
    createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: selection.start
    })
  const enteredByDirection: DocumentArrowDirection =
    direction === 'backspace' ? 'left' : 'right'

  if (target.kind === 'invisibleSource') {
    return applyDocumentInvisibleSourceRange(state, target.range, {
      enteredByDirection,
      range: target.range,
      returnRange: selectedSourceRange
    })
  }

  return applyDocumentStructureSelectionRange(
    state,
    target.range,
    createDocumentStructureSelectionOrigin(state, enteredByDirection, selectedSourceRange)
  )
}

function isDocumentDeletingHorizontalWhitespace(
  state: EditorState,
  selection: SourceSelection,
  direction: DocumentDeletionDirection
): boolean {
  if (direction === 'backspace') {
    if (selection.start === 0) {
      return false
    }

    return isHorizontalWhitespace(
      state.source.slice(previousSourceOffset(state.source, selection.start), selection.start)
    )
  }

  if (selection.end === state.source.length) {
    return false
  }

  return isHorizontalWhitespace(
    state.source.slice(selection.end, nextSourceOffset(state.source, selection.end))
  )
}

export function canApplyDocumentTargetMoveResolution(
  currentState: EditorState,
  {
    requestKey,
    workspace,
    previousRange
  }: {
    requestKey: string
    workspace: WorkspaceState
    previousRange: SourceRange | null
  }
): boolean {
  const currentWorkspace = createDocumentTargetMoveWorkspace(currentState)
  const hasResolvableDocumentSurface =
    currentState.compileStatus === 'success' ||
    isDocumentAnchorPreviewPatch(currentState.pendingSourcePatch)

  return (
    createEditorCompileRequestKey(currentState) === requestKey &&
    currentWorkspace.renderGeneration === workspace.renderGeneration &&
    currentWorkspace.sourceRevision === workspace.sourceRevision &&
    hasResolvableDocumentSurface &&
    currentState.preview.kind === 'typst' &&
    (!previousRange || isSameSourceRange(currentState.selectedSourceRange, previousRange))
  )
}

export function applyDocumentTargetMoveIntent(
  state: EditorState,
  intent: DocumentTargetMoveIntent
): EditorState | null {
  switch (intent.kind) {
    case 'text-caret':
      if (isSameSourceRange(state.selectedSourceRange, intent.range)) {
        return state
      }

      return applyDocumentTextCaretRange(state, intent.range)
    case 'placeholder-anchor':
      if (
        isSameSourceRange(state.selectedSourceRange, intent.range) &&
        hasActiveDocumentFeedback(state)
      ) {
        return state
      }

      return applyDocumentPlaceholderAnchorRange(state, intent.range)
    case 'visible-structure':
      if (isSameSourceRange(state.selectedSourceRange, intent.range)) {
        const origin = state.documentStructureSelectionReturnTarget
        if (
          origin &&
          isOppositeDocumentArrowDirection(intent.fromDirection, origin.enteredByDirection)
        ) {
          return applyDocumentSelectionOriginRange(state, origin)
        }

        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange)
      }

      return applyDocumentStructureSelectionRange(
        state,
        intent.range,
        createDocumentStructureSelectionOrigin(state, intent.fromDirection, intent.returnRange)
      )
    case 'invisible-source':
      return applyDocumentInvisibleSourceRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange
      })
    case 'provider-coarse':
      return applyDocumentProviderCoarseRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange
      })
  }
}

function hasActiveDocumentFeedback(state: EditorState): boolean {
  return (
    state.selectedRenderedPositions.length > 0 ||
    state.selectedRenderedSelectionBoxes.length > 0 ||
    state.documentInvisibleSourceTarget !== null ||
    state.documentProviderCoarseTarget !== null ||
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  )
}

function createDocumentStructureSelectionOrigin(
  state: EditorState,
  enteredByDirection: DocumentArrowDirection,
  fallbackOriginRange: SourceRange
): DocumentStructureSelectionReturnTarget {
  const originRange = cloneSourceRange(state.selectedSourceRange ?? fallbackOriginRange)
  const originKind =
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch) &&
    isSameSourceRange(state.pendingSourcePatch.selectedSourceRange, originRange)
      ? 'placeholder-anchor'
      : isCollapsedSourceRange(originRange)
        ? 'text-caret'
        : 'source-range'

  return {
    enteredByDirection,
    originKind,
    originRange
  }
}

function applyDocumentSelectionOriginRange(
  state: EditorState,
  origin: DocumentStructureSelectionReturnTarget
): EditorState {
  if (origin.originKind === 'placeholder-anchor') {
    return applyDocumentPlaceholderAnchorRange(state, origin.originRange)
  }

  if (origin.originKind === 'text-caret') {
    return applyDocumentTextCaretRange(state, origin.originRange)
  }

  return {
    ...applySelectedSourceRange(state, origin.originRange),
    documentStructureSelectionReturnTarget: null
  }
}

export function applyDocumentCaretMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): EditorState {
  const selectedSourceRange = createDocumentCaretMoveTargetRange(
    state,
    direction,
    granularity
  )
  if (!selectedSourceRange) {
    return state
  }

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    hasActiveDocumentFeedback(state)
  ) {
    return state
  }

  return applyDocumentTargetCaretRange(state, selectedSourceRange)
}

export function applyDocumentProviderMissPlaceholderAnchor(state: EditorState): EditorState {
  if (!isDocumentEditingSurfaceActive(state) || state.source.length > 0) {
    return state
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: 0
    })
  )
}

export function applyDocumentStructureSelectionRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  returnTarget: DocumentStructureSelectionReturnTarget
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: {
      enteredByDirection: returnTarget.enteredByDirection,
      originKind: returnTarget.originKind,
      originRange: cloneSourceRange(returnTarget.originRange)
    },
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentInvisibleSourceRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  target: Omit<DocumentInvisibleSourceTarget, 'anchorBoxes'>
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state)
    },
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentProviderCoarseRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  target: Omit<DocumentProviderCoarseTarget, 'anchorBoxes'>
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state)
    },
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function createDocumentTargetAnchorBoxes(state: EditorState): RenderedSelectionBox[] {
  if (state.selectedRenderedSelectionBoxes.length > 0) {
    return state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }

  return state.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}

export function applyDocumentSelectionMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const anchorOffset =
    state.documentSelectionAnchorOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.end : selection.start)
  const focusOffset =
    state.documentSelectionFocusOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.start : selection.end)
  const nextFocusOffset = createDocumentSelectionMoveFocusOffset(
    state.source,
    focusOffset,
    direction,
    granularity
  )
  const selectedSourceRange = createSourceRangeForSelection({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selection: {
      start: Math.min(anchorOffset, nextFocusOffset),
      end: Math.max(anchorOffset, nextFocusOffset)
    }
  })

  return {
    ...state,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: anchorOffset,
    documentSelectionFocusOffset: nextFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function isBackwardDocumentArrowDirection(direction: DocumentArrowDirection): boolean {
  return direction === 'left' || direction === 'up'
}

function isOppositeDocumentArrowDirection(
  direction: DocumentArrowDirection,
  previousDirection: DocumentArrowDirection
): boolean {
  return (
    (direction === 'left' && previousDirection === 'right') ||
    (direction === 'right' && previousDirection === 'left') ||
    (direction === 'up' && previousDirection === 'down') ||
    (direction === 'down' && previousDirection === 'up')
  )
}

function createDocumentSelectionMoveFocusOffset(
  source: string,
  focusOffset: number,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (direction === 'left') {
    return granularity === 'word'
      ? previousDocumentWordBoundaryOffset(source, focusOffset)
      : previousSourceOffset(source, focusOffset)
  }

  if (direction === 'right') {
    return granularity === 'word'
      ? nextDocumentWordBoundaryOffset(source, focusOffset)
      : nextSourceOffset(source, focusOffset)
  }

  return sourceOffsetOnAdjacentLine(source, focusOffset, direction)
}

function createDocumentCaretMoveOffset(
  source: string,
  selection: SourceSelection,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (selection.start !== selection.end) {
    return direction === 'left' || direction === 'up' ? selection.start : selection.end
  }

  if (direction === 'left') {
    return granularity === 'word'
      ? previousDocumentWordBoundaryOffset(source, selection.start)
      : previousSourceOffset(source, selection.start)
  }

  if (direction === 'right') {
    return granularity === 'word'
      ? nextDocumentWordBoundaryOffset(source, selection.end)
      : nextSourceOffset(source, selection.end)
  }

  return sourceOffsetOnAdjacentLine(source, selection.start, direction)
}

export function applyDocumentCompositionCommit(
  state: EditorState,
  text: string
): EditorState {
  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return commitDocumentCompositionPreview(state, text)
  }

  if (!text) {
    return state
  }

  return applyDocumentSourceReplacement(state, text)
}

export function applyDocumentCompositionPreview(
  state: EditorState,
  text: string
): EditorState {
  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  if (!text) {
    return applyDocumentCompositionCancel(state)
  }

  const activePatch = isDocumentCompositionPreviewPatch(state.pendingSourcePatch)
    ? state.pendingSourcePatch
    : null
  const originalSource = activePatch?.originalSource ?? state.source
  const editableSelection = activePatch ? null : createEditableDocumentSelection(state)
  const sourceRange =
    activePatch?.sourceRange ??
    (editableSelection
      ? createSourceRangeForSelection({
          source: originalSource,
          mainFilePath: state.workspace.mainFilePath,
          selection: editableSelection
        })
      : null)

  if (!sourceRange) {
    return state
  }

  const selection = createSourceSelectionForRange({
    source: originalSource,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: sourceRange
  })

  if (!selection) {
    return state
  }

  const draftSource =
    originalSource.slice(0, selection.start) +
    text +
    originalSource.slice(selection.end)
  const selectedSourceRange = createCollapsedSourceRange({
    source: draftSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: selection.start + text.length
  })
  const pendingSourcePatch: DocumentCompositionPreviewPatch = activePatch
    ? {
        ...activePatch,
        draftSource,
        selectedSourceRange
      }
    : {
        kind: 'document-composition-preview',
        originalSource,
        draftSource,
        sourceRange,
        selectedSourceRange,
        originalPreview: state.preview,
        originalRenderGeneration: state.workspace.renderGeneration,
        originalCompileStatus: state.compileStatus,
        originalSelectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
          ...position
        })),
        originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map(
          (box) => ({ ...box })
        )
      }

  return {
    ...state,
    source: draftSource,
    pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentCompositionCancel(state: EditorState): EditorState {
  if (!isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch

  return {
    ...state,
    source: patch.originalSource,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch: null,
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange: patch.sourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: patch.originalSelectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    preview: patch.originalPreview
  }
}

export function applyDocumentBackspace(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  if (selection.start !== selection.end) {
    return applyDocumentSourceReplacement(state, '', selection)
  }

  if (selection.start === 0) {
    return state
  }

  const emptyStructureDegradeRange = createEmptyDocumentStructureBackspaceDegradeRange(
    state.source,
    selection.start
  )
  if (emptyStructureDegradeRange) {
    return applyDocumentSourceReplacement(state, '', emptyStructureDegradeRange)
  }

  return applyDocumentSourceReplacement(state, '', {
    start: previousSourceOffset(state.source, selection.start),
    end: selection.end
  })
}

export function applyDocumentDelete(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  if (selection.start !== selection.end) {
    return applyDocumentSourceReplacement(state, '', selection)
  }

  if (selection.end === state.source.length) {
    return state
  }

  return applyDocumentSourceReplacement(state, '', {
    start: selection.start,
    end: nextSourceOffset(state.source, selection.end)
  })
}

export function applyDocumentCut(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start === selection.end) {
    return state
  }

  return applyDocumentSourceReplacement(state, '', selection)
}

export function applyDocumentPaste(state: EditorState, text: string): EditorState {
  if (!text) {
    return state
  }

  return applyDocumentSourceReplacement(state, text)
}

export function applySourceLensPreviewDraft(
  state: EditorState,
  {
    range,
    replacement
  }: {
    range: SourceRange
    replacement: string
  }
): EditorState {
  const activePatch =
    isSourceLensPreviewPatch(state.pendingSourcePatch) &&
    isSameSourceRange(state.pendingSourcePatch.sourceRange, range)
    ? state.pendingSourcePatch
    : null
  const filePath = activePatch?.filePath ?? range.filePath
  const originalSource =
    activePatch?.originalSource ??
    state.workspace.files[filePath]?.contents ??
    (filePath === state.workspace.mainFilePath ? state.source : null)
  if (originalSource === null) {
    return state
  }

  const selection = createSourceSelectionForRange({
    source: originalSource,
    mainFilePath: filePath,
    selectedSourceRange: range
  })

  if (!selection) {
    return state
  }

  const nextSource =
    originalSource.slice(0, selection.start) +
    replacement +
    originalSource.slice(selection.end)
  if (activePatch && nextSource === activePatch.draftSource) {
    return state
  }
  if (!activePatch && nextSource === originalSource) {
    return state
  }

  const selectedSourceRange = createCollapsedSourceRange({
    source: nextSource,
    mainFilePath: filePath,
    offset: selection.start + replacement.length
  })
  const pendingSourcePatch: SourceLensPreviewPatch = activePatch
    ? {
        ...activePatch,
        draftSource: nextSource,
        selectedSourceRange
      }
    : {
        kind: 'source-lens-preview',
        filePath,
        originalSource,
        draftSource: nextSource,
        sourceRange: range,
        selectedSourceRange,
        originalPreview: state.preview,
        originalRenderGeneration: state.workspace.renderGeneration,
        originalCompileStatus: state.compileStatus,
        originalSelectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
          ...position
        })),
        originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map(
          (box) => ({ ...box })
        )
      }

  return {
    ...state,
    source: state.source,
    pendingSourcePatch,
    compileStatus: 'compiling',
    compileError: null,
    selectedSourceRange: range,
    selectionLadderStack: [],
    selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    }))
  }
}

export function cancelSourceLensPreviewDraft(state: EditorState): EditorState {
  if (!isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch

  return {
    ...state,
    source:
      patch.filePath === state.workspace.mainFilePath ? patch.originalSource : state.source,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch: null,
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange: patch.sourceRange,
    selectionLadderStack: [],
    selectedRenderedPositions: patch.originalSelectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    preview: patch.originalPreview
  }
}

export function commitSourceLensPreviewDraft(state: EditorState): EditorState {
  if (!isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch
  if (patch.draftSource === patch.originalSource) {
    return cancelSourceLensPreviewDraft(state)
  }

  const draftSourceRevision = state.workspace.sourceRevision + 1
  if (
    state.compileStatus !== 'success' ||
    state.preview.snapshot.sourceRevision !== draftSourceRevision
  ) {
    return state
  }

  const committedSource =
    state.workspace.files[patch.filePath]?.contents ?? patch.originalSource
  if (committedSource !== patch.originalSource) {
    return state
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: patch.filePath,
      before: patch.originalSource,
      after: patch.draftSource
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange: patch.selectedSourceRange
    }
  })

  return {
    ...state,
    source:
      patch.filePath === state.workspace.mainFilePath
        ? patch.draftSource
        : workspace.files[workspace.mainFilePath]?.contents ?? state.source,
    workspace,
    history,
    pendingSourcePatch: null,
    compileError: null,
    selectedSourceRange: patch.selectedSourceRange,
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    selectionLadderStack: [],
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyEditorHistoryUndo(state: EditorState): EditorState {
  const transaction = state.history.undoStack.at(-1)
  if (!transaction) {
    return state
  }

  const { workspace, history } = undoHistoryTransaction({
    workspace: state.workspace,
    history: state.history
  })
  const source = workspace.files[workspace.mainFilePath]?.contents ?? state.source

  return applyEditorSourceResult(state, {
    source,
    workspace,
    history,
    selectedSourceRange: createHistorySourceRange({
      transaction,
      source,
      mainFilePath: workspace.mainFilePath,
      direction: 'undo'
    })
  })
}

export function applyEditorHistoryRedo(state: EditorState): EditorState {
  const transaction = state.history.redoStack.at(-1)
  if (!transaction) {
    return state
  }

  const { workspace, history } = redoHistoryTransaction({
    workspace: state.workspace,
    history: state.history
  })
  const source = workspace.files[workspace.mainFilePath]?.contents ?? state.source

  return applyEditorSourceResult(state, {
    source,
    workspace,
    history,
    selectedSourceRange: createHistorySourceRange({
      transaction,
      source,
      mainFilePath: workspace.mainFilePath,
      direction: 'redo'
    })
  })
}

export function applyRenderedSvgPages(
  state: EditorState,
  svgPages: RenderedSvgPage[]
): EditorState {
  const renderedSvgPages = createRenderedSvgPagesWithReuse(state.preview.svgPages, svgPages)

  if (isCompileOnlyPreviewPatch(state.pendingSourcePatch)) {
    const compileWorkspace = createEditorCompileWorkspace(state)
    const { workspace, snapshot } = recordSuccessfulRender(compileWorkspace, {
      pages: renderedSvgPages.map((page) => ({
        pageIndex: page.pageIndex,
        pageSize: { ...page.pageSize },
        pageOffset: getRenderedSvgPageOffset(page)
      }))
    })

    return {
      ...state,
      workspace: {
        ...state.workspace,
        renderGeneration: workspace.renderGeneration
      },
      compileStatus: 'success',
      compileError: null,
      selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
        ...position
      })),
      selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
        ...box
      })),
      preview: {
        kind: 'typst',
        lines: [],
        svgPages: renderedSvgPages,
        snapshot
      }
    }
  }

  const committedState = commitPendingSourcePatch(state)
  const { workspace, snapshot } = recordSuccessfulRender(committedState.workspace, {
    pages: renderedSvgPages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: getRenderedSvgPageOffset(page)
    }))
  })

  return {
    ...committedState,
    workspace,
    compileStatus: 'success',
    compileError: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: {
      kind: 'typst',
      lines: [],
      svgPages: renderedSvgPages,
      snapshot
    }
  }
}

export function applyIncrementalSvgRenderResult(
  state: EditorState,
  result: IncrementalSvgRenderStateResult
): EditorState {
  return applyRenderedSvgPages(
    state,
    result.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset },
      svg: ''
    }))
  )
}

function createRenderedSvgPagesWithReuse(
  previousPages: RenderedSvgPage[],
  nextPages: RenderedSvgPage[]
): RenderedSvgPage[] {
  const normalizedNextPages = normalizeRenderedSvgPageOffsets(nextPages)
  const previousPageByIndex = new Map(
    previousPages.map((page) => [page.pageIndex, page] as const)
  )

  return normalizedNextPages.map((page) => {
    const previousPage = previousPageByIndex.get(page.pageIndex)
    if (previousPage && isSameRenderedSvgPage(previousPage, page)) {
      return previousPage
    }

    return {
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: getRenderedSvgPageOffset(page),
      svg: page.svg
    }
  })
}

function normalizeRenderedSvgPageOffsets(nextPages: RenderedSvgPage[]): RenderedSvgPage[] {
  let nextPageY = 0

  return nextPages.map((page, pageOrderIndex) => {
    const pageOffset = page.pageOffset
      ? { ...page.pageOffset }
      : { x: 0, y: nextPageY + (pageOrderIndex === 0 ? 0 : typstSvgPageGapPt) }

    nextPageY = pageOffset.y + page.pageSize.height

    return {
      ...page,
      pageOffset
    }
  })
}

function isSameRenderedSvgPage(left: RenderedSvgPage, right: RenderedSvgPage): boolean {
  const leftOffset = getRenderedSvgPageOffset(left)
  const rightOffset = getRenderedSvgPageOffset(right)

  return (
    left.pageIndex === right.pageIndex &&
    left.pageSize.width === right.pageSize.width &&
    left.pageSize.height === right.pageSize.height &&
    leftOffset.x === rightOffset.x &&
    leftOffset.y === rightOffset.y &&
    left.svg === right.svg
  )
}

function getRenderedSvgPageOffset(page: Pick<RenderedSvgPage, 'pageOffset'>): {
  x: number
  y: number
} {
  return page.pageOffset ? { ...page.pageOffset } : { x: 0, y: 0 }
}

export function createEditorCompileWorkspace(state: EditorState): WorkspaceState {
  if (!state.pendingSourcePatch) {
    return state.workspace
  }

  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.pendingSourcePatch.filePath]: {
          path: state.pendingSourcePatch.filePath,
          contents: state.pendingSourcePatch.draftSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.workspace.mainFilePath]: {
          path: state.workspace.mainFilePath,
          contents: state.pendingSourcePatch.draftSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.workspace.mainFilePath]: {
          path: state.workspace.mainFilePath,
          contents: state.pendingSourcePatch.anchorSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  return {
    ...state.workspace,
    files: {
      ...state.workspace.files,
      [state.workspace.mainFilePath]: {
        path: state.workspace.mainFilePath,
        contents: state.source
      }
    },
    sourceRevision: state.workspace.sourceRevision + 1
  }
}

export function createEditorCompileDelayMs(state: EditorState): number {
  return isSourceLensPreviewPatch(state.pendingSourcePatch)
    ? SOURCE_LENS_PREVIEW_DEBOUNCE_MS
    : 0
}

export function createEditorCompileRequestKey(state: EditorState): string {
  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'source-lens-preview',
      state.workspace.sourceRevision,
      state.pendingSourcePatch.filePath,
      state.pendingSourcePatch.draftSource
    ])
  }

  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'document-composition-preview',
      state.workspace.sourceRevision,
      state.workspace.mainFilePath,
      state.pendingSourcePatch.draftSource
    ])
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'document-anchor-preview',
      state.workspace.sourceRevision,
      state.workspace.mainFilePath,
      state.pendingSourcePatch.anchorSource
    ])
  }

  return JSON.stringify([
    state.pendingSourcePatch ? 'document-draft' : 'workspace',
    state.workspace.sourceRevision,
    state.workspace.mainFilePath,
    state.source
  ])
}

export function createRenderedHitForPagePoint(
  state: EditorState,
  hit: {
    pageIndex: number
    pagePoint: PagePoint
  }
): RenderedHit {
  return createRenderedHitForSnapshot(state.preview.snapshot, hit)
}

export function createPagePointFromClientPoint({
  clientPoint,
  pageRect,
  pageSize
}: {
  clientPoint: PagePoint
  pageRect: PageRect
  pageSize: {
    width: number
    height: number
  }
}): PagePoint {
  return {
    x: ((clientPoint.x - pageRect.left) / pageRect.width) * pageSize.width,
    y: ((clientPoint.y - pageRect.top) / pageRect.height) * pageSize.height
  }
}

export function createPageOverlayPoint({
  pagePoint,
  pageSize
}: {
  pagePoint: PagePoint
  pageSize: {
    width: number
    height: number
  }
}): PageOverlayPoint {
  return {
    leftPercent: (pagePoint.x / pageSize.width) * 100,
    topPercent: (pagePoint.y / pageSize.height) * 100
  }
}

export function createPageOverlayCaretBox({
  position,
  pageSize
}: {
  position: RenderedPosition
  pageSize: {
    width: number
    height: number
  }
}): PageOverlayCaretBox {
  return {
    leftPercent: (position.x / pageSize.width) * 100,
    topPercent: ((position.y - position.height) / pageSize.height) * 100,
    heightPercent: (position.height / pageSize.height) * 100
  }
}

export function createRenderedSelectionBoxes({
  startPositions,
  endPositions
}: {
  startPositions: RenderedPosition[]
  endPositions: RenderedPosition[]
}): RenderedSelectionBox[] {
  const boxes: RenderedSelectionBox[] = []

  for (const startPosition of startPositions) {
    const endPosition = endPositions.find(
      (candidate) => candidate.pageIndex === startPosition.pageIndex
    )
    if (!endPosition) {
      continue
    }

    const left = Math.min(startPosition.x, endPosition.x)
    const right = Math.max(startPosition.x, endPosition.x)
    const height = Math.max(startPosition.height, endPosition.height)

    boxes.push({
      pageIndex: startPosition.pageIndex,
      x: left,
      y: Math.max(startPosition.y, endPosition.y),
      width: Math.max(2, right - left),
      height
    })
  }

  return boxes
}

export function createPageOverlaySelectionBox({
  box,
  pageSize
}: {
  box: RenderedSelectionBox
  pageSize: {
    width: number
    height: number
  }
}): PageOverlaySelectionBox {
  return {
    leftPercent: (box.x / pageSize.width) * 100,
    topPercent: ((box.y - box.height) / pageSize.height) * 100,
    widthPercent: (box.width / pageSize.width) * 100,
    heightPercent: (box.height / pageSize.height) * 100
  }
}

export function createSourceLensOverlayAnchor({
  box,
  pageSize
}: {
  box: RenderedSelectionBox
  pageSize: {
    width: number
    height: number
  }
}): SourceLensOverlayAnchor {
  const selectionLeft = box.x
  const selectionRight = box.x + box.width
  const selectionTop = box.y - box.height
  const selectionBottom = box.y
  const horizontalPlacement =
    selectionRight / pageSize.width > SOURCE_LENS_EDGE_FLIP_RATIO ? 'left' : 'right'
  const verticalPlacement =
    box.y / pageSize.height > SOURCE_LENS_EDGE_FLIP_RATIO ? 'above' : 'below'

  return {
    leftPercent:
      ((horizontalPlacement === 'left' ? selectionLeft : selectionRight) / pageSize.width) *
      100,
    topPercent:
      ((verticalPlacement === 'above' ? selectionTop : selectionBottom) / pageSize.height) *
      100,
    horizontalPlacement,
    verticalPlacement
  }
}

export function createSourceSelectionForRange({
  source,
  mainFilePath,
  selectedSourceRange
}: {
  source: string
  mainFilePath: string
  selectedSourceRange: SourceRange | null
}): SourceSelection | null {
  if (!selectedSourceRange) {
    return null
  }

  if (
    selectedSourceRange.filePath !== mainFilePath ||
    selectedSourceRange.start.path !== mainFilePath ||
    selectedSourceRange.end.path !== mainFilePath
  ) {
    return null
  }

  const start = selectedSourceRange.start.offset
  const end = selectedSourceRange.end.offset
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  ) {
    return null
  }

  return { start, end }
}

export function createSelectedSourceText({
  source,
  mainFilePath,
  selectedSourceRange
}: {
  source: string
  mainFilePath: string
  selectedSourceRange: SourceRange | null
}): string | null {
  const selection = createSourceSelectionForRange({ source, mainFilePath, selectedSourceRange })
  if (!selection || selection.start === selection.end) {
    return null
  }

  return source.slice(selection.start, selection.end)
}

export function createDocumentWhitespaceHint(
  state: EditorState
): DocumentWhitespaceHint | null {
  if (!isDocumentEditingSurfaceActive(state)) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: state.selectedSourceRange
  })
  if (!selection || selection.start !== selection.end) {
    return null
  }

  const offset = selection.start
  const spaces = countTrailingSpacesOnCurrentLine(state.source, offset)
  if (spaces >= 2) {
    return {
      kind: 'spaces',
      count: spaces,
      label: `${spaces}␣`
    }
  }

  const blankLines = countBlankLinesBeforeDocumentCaret(state.source, offset)
  if (blankLines >= 1) {
    return {
      kind: 'blank-lines',
      count: blankLines,
      label: blankLines === 1 ? '↵' : `${blankLines}↵`
    }
  }

  return null
}

function countTrailingSpacesOnCurrentLine(source: string, offset: number): number {
  let count = 0
  let cursor = offset
  const currentLineStart = lineStartOffset(source, offset)

  while (cursor > currentLineStart) {
    const previousOffset = previousSourceOffset(source, cursor)
    if (source.slice(previousOffset, cursor) !== ' ') {
      break
    }

    count += 1
    cursor = previousOffset
  }

  return count
}

function countBlankLinesBeforeDocumentCaret(source: string, offset: number): number {
  const currentLineStart = lineStartOffset(source, offset)
  const currentLineEnd = lineEndOffset(source, offset)
  const currentLineBeforeCaret = source.slice(currentLineStart, offset)
  const currentLineAfterCaret = source.slice(offset, currentLineEnd)

  if (currentLineBeforeCaret.trim().length > 0) {
    return 0
  }

  let count = 0
  if (
    (currentLineStart > 0 || source.length === 0) &&
    currentLineAfterCaret.trim().length === 0
  ) {
    count += 1
  }

  let cursor = currentLineStart
  while (cursor > 0) {
    const previousLineEnd = cursor - 1
    const previousLineStart = lineStartOffset(source, previousLineEnd)
    const previousLine = source.slice(previousLineStart, previousLineEnd)

    if (previousLine.trim().length > 0) {
      break
    }

    count += 1
    cursor = previousLineStart
  }

  return count
}

export function createSelectedWorkspaceSourceText({
  workspace,
  selectedSourceRange
}: {
  workspace: WorkspaceState
  selectedSourceRange: SourceRange | null
}): string | null {
  if (!selectedSourceRange) {
    return null
  }

  const source = workspace.files[selectedSourceRange.filePath]?.contents
  if (source === undefined) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: selectedSourceRange.filePath,
    selectedSourceRange
  })
  if (!selection || selection.start === selection.end) {
    return null
  }

  return source.slice(selection.start, selection.end)
}

export function createSourcePaneState(state: EditorState): SourcePaneState {
  const selectedFilePath = state.selectedSourceRange?.filePath
  const filePath =
    selectedFilePath && state.workspace.files[selectedFilePath]
      ? selectedFilePath
      : state.workspace.files[state.activeSourceFilePath]
        ? state.activeSourceFilePath
        : state.workspace.mainFilePath
  const source =
    filePath === state.workspace.mainFilePath
      ? state.source
      : state.workspace.files[filePath]?.contents ?? ''
  const selectedSourceRange =
    state.selectedSourceRange?.filePath === filePath ? state.selectedSourceRange : null
  const document = {
    ...createSourceEditorDocument({
      workspace: state.workspace,
      filePath
    }),
    text: source
  }

  return {
    filePath,
    document,
    source,
    sourceSelection: createSourceSelectionForRange({
      source,
      mainFilePath: filePath,
      selectedSourceRange
    })
  }
}

export function createSourcePaneSelectionScrollTop({
  source,
  selection,
  currentScrollTop,
  clientHeight,
  lineHeight,
  paddingTop,
  paddingBottom
}: {
  source: string
  selection: SourceSelection
} & SourcePaneSelectionScrollMetrics): number {
  if (
    !Number.isFinite(currentScrollTop) ||
    !Number.isFinite(clientHeight) ||
    !Number.isFinite(lineHeight) ||
    !Number.isFinite(paddingTop) ||
    !Number.isFinite(paddingBottom) ||
    clientHeight <= 0 ||
    lineHeight <= 0
  ) {
    return currentScrollTop
  }

  const sourceLength = source.length
  const selectionStart = Math.min(
    Math.max(Math.min(selection.start, selection.end), 0),
    sourceLength
  )
  const lineIndex = countSourceLinesBeforeOffset(source, selectionStart)
  const lineCount = countSourceLinesBeforeOffset(source, sourceLength) + 1
  const lineTop = paddingTop + lineIndex * lineHeight
  const lineBottom = lineTop + lineHeight
  const viewportMargin = Math.max(lineHeight * 2, paddingTop, paddingBottom)
  const visibleTop = currentScrollTop + viewportMargin
  const visibleBottom = currentScrollTop + clientHeight - viewportMargin
  const maxScrollTop = Math.max(
    0,
    paddingTop + lineCount * lineHeight + paddingBottom - clientHeight
  )

  if (lineTop < visibleTop) {
    return Math.max(0, Math.min(maxScrollTop, lineTop - viewportMargin))
  }

  if (lineBottom > visibleBottom) {
    return Math.max(0, Math.min(maxScrollTop, lineBottom - clientHeight + viewportMargin))
  }

  return currentScrollTop
}

export function createSourceRangeForSelection({
  source,
  mainFilePath,
  selection
}: {
  source: string
  mainFilePath: string
  selection: SourceSelection
}): SourceRange | null {
  const { start, end } = selection
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  ) {
    return null
  }

  return {
    filePath: mainFilePath,
    start: createSourcePositionForOffset({ source, path: mainFilePath, offset: start }),
    end: createSourcePositionForOffset({ source, path: mainFilePath, offset: end })
  }
}

export function createSourceRangeBetweenSourceRanges({
  source,
  anchorRange,
  focusRange
}: {
  source: string
  anchorRange: SourceRange
  focusRange: SourceRange
}): SourceRange | null {
  if (anchorRange.filePath !== focusRange.filePath) {
    return null
  }

  const start = Math.min(
    anchorRange.start.offset,
    anchorRange.end.offset,
    focusRange.start.offset,
    focusRange.end.offset
  )
  const end = Math.max(
    anchorRange.start.offset,
    anchorRange.end.offset,
    focusRange.start.offset,
    focusRange.end.offset
  )

  return createSourceRangeForSelection({
    source,
    mainFilePath: anchorRange.filePath,
    selection: { start, end }
  })
}

function countSourceLinesBeforeOffset(source: string, offset: number): number {
  let lineCount = 0
  const boundedOffset = Math.min(Math.max(offset, 0), source.length)
  for (let index = 0; index < boundedOffset; index += 1) {
    if (source.charCodeAt(index) === 10) {
      lineCount += 1
    }
  }
  return lineCount
}

export function createCompileErrorSummary(error: unknown): string {
  const rawMessage =
    error instanceof Error && error.message.trim() ? error.message : String(error).trim()
  if (!rawMessage) {
    return 'Typst compile failed'
  }

  const lines = rawMessage
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const typstLine = lines.find((line) => line.includes('failed to compile Typst source:'))
  if (typstLine) {
    return typstLine.slice(typstLine.indexOf('failed to compile Typst source:'))
  }

  return lines[0] ?? 'Typst compile failed'
}

export function applySelectedSourceRange(
  state: EditorState,
  selectedSourceRange: SourceRange | null
): EditorState {
  if (
    selectedSourceRange &&
    !isWorkspaceEditableSourceRange(state.workspace, selectedSourceRange)
  ) {
    return state
  }

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    !isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applySourceEditorSelection(
  state: EditorState,
  sourceEditorRange: SourceRange | null
): EditorState {
  const nextActiveSourceFilePath =
    sourceEditorRange && state.workspace.files[sourceEditorRange.filePath]
      ? sourceEditorRange.filePath
      : state.activeSourceFilePath

  if (
    state.activeEditingSurface === 'source' &&
    state.selectedSourceRange === null &&
    state.selectionLadderStack.length === 0 &&
    state.documentStructureSelectionReturnTarget === null &&
    state.documentInvisibleSourceTarget === null &&
    state.documentProviderCoarseTarget === null &&
    state.documentSelectionAnchorOffset === null &&
    state.documentSelectionFocusOffset === null &&
    state.selectedRenderedPositions.length === 0 &&
    state.selectedRenderedSelectionBoxes.length === 0 &&
    state.activeSourceFilePath === nextActiveSourceFilePath &&
    !isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return state
  }

  return {
    ...state,
    activeEditingSurface: 'source',
    activeSourceFilePath: nextActiveSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(state, null),
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function isWorkspaceEditableSourceRange(
  workspace: WorkspaceState,
  selectedSourceRange: SourceRange
): boolean {
  const source = workspace.files[selectedSourceRange.filePath]?.contents
  if (source === undefined) {
    return false
  }

  return (
    createSourceSelectionForRange({
      source,
      mainFilePath: selectedSourceRange.filePath,
      selectedSourceRange
    }) !== null
  )
}

export function applySelectionLadderExpansion(
  state: EditorState,
  expandedSourceRange: SourceRange
): EditorState {
  const currentRange = state.selectedSourceRange
  if (!currentRange || isSameSourceRange(currentRange, expandedSourceRange)) {
    return state
  }

  return {
    ...applySelectedSourceRange(state, expandedSourceRange),
    selectionLadderStack: [...state.selectionLadderStack, currentRange]
  }
}

export function applySelectionLadderShrink(state: EditorState): EditorState {
  const previousRange = state.selectionLadderStack.at(-1)
  if (!previousRange) {
    return state
  }

  return {
    ...applySelectedSourceRange(state, previousRange),
    selectionLadderStack: state.selectionLadderStack.slice(0, -1)
  }
}

export function applyDocumentDragSelection(
  state: EditorState,
  {
    selectedSourceRange,
    anchorRange,
    focusRange
  }: {
    selectedSourceRange: SourceRange
    anchorRange: SourceRange
    focusRange: SourceRange
  }
): EditorState {
  if (
    !isWorkspaceEditableSourceRange(state.workspace, selectedSourceRange) ||
    !isWorkspaceEditableSourceRange(state.workspace, anchorRange) ||
    !isWorkspaceEditableSourceRange(state.workspace, focusRange)
  ) {
    return state
  }

  const canContinueMainFileSelection =
    selectedSourceRange.filePath === state.workspace.mainFilePath &&
    anchorRange.filePath === state.workspace.mainFilePath &&
    focusRange.filePath === state.workspace.mainFilePath
  const documentSelectionAnchorOffset = canContinueMainFileSelection
    ? anchorRange.start.offset
    : null
  const documentSelectionFocusOffset = canContinueMainFileSelection
    ? focusRange.end.offset
    : null

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    state.documentSelectionAnchorOffset === documentSelectionAnchorOffset &&
    state.documentSelectionFocusOffset === documentSelectionFocusOffset
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset,
    documentSelectionFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentShiftClickSelection(
  state: EditorState,
  focusRange: SourceRange
): EditorState {
  const currentRange = state.selectedSourceRange
  if (!currentRange || currentRange.filePath !== focusRange.filePath) {
    return state
  }

  const source = state.workspace.files[focusRange.filePath]?.contents
  if (source === undefined) {
    return state
  }

  const anchorOffset =
    focusRange.filePath === state.workspace.mainFilePath &&
    state.documentSelectionAnchorOffset !== null
      ? state.documentSelectionAnchorOffset
      : currentRange.start.offset
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: anchorOffset, end: anchorOffset }
  })
  if (!anchorRange) {
    return state
  }

  const selectedRange = createSourceRangeBetweenSourceRanges({
    source,
    anchorRange,
    focusRange
  })

  return selectedRange
    ? applyDocumentDragSelection(state, {
        selectedSourceRange: selectedRange,
        anchorRange,
        focusRange
      })
    : state
}

export function canApplyResolvedDocumentDragSelection({
  currentRequestId,
  lastAppliedRequestId,
  requestId,
  requireActiveDrag,
  hasActiveDrag
}: {
  currentRequestId: number
  lastAppliedRequestId: number
  requestId: number
  requireActiveDrag: boolean
  hasActiveDrag: boolean
}): boolean {
  if (requestId <= lastAppliedRequestId) {
    return false
  }

  if (requireActiveDrag) {
    return hasActiveDrag
  }

  return requestId === currentRequestId
}

export function applyDocumentDoubleClickSelection(
  state: EditorState,
  focusRange: SourceRange
): EditorState {
  const source = state.workspace.files[focusRange.filePath]?.contents
  if (source === undefined) {
    return state
  }

  const selection = createDocumentTextRunSelection({
    source,
    focusRange
  })
  if (!selection) {
    return state
  }

  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection
  })
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: selection.start, end: selection.start }
  })
  const focusBoundaryRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: selection.end, end: selection.end }
  })

  return selectedSourceRange && anchorRange && focusBoundaryRange
    ? applyDocumentDragSelection(state, {
        selectedSourceRange,
        anchorRange,
        focusRange: focusBoundaryRange
      })
    : state
}

export function applySelectedRenderedPositions(
  state: EditorState,
  selectedRenderedPositions: RenderedPosition[]
): EditorState {
  if (
    selectedRenderedPositions.length === 0 &&
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.pendingSourcePatch,
      'no rendered text caret positions for placeholder anchor'
    )
  }

  return {
    ...state,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    selectedRenderedPositions: selectedRenderedPositions.map((position) => ({ ...position })),
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentCaretMappingResult(
  state: EditorState,
  result:
    | { kind: 'positions'; positions: RenderedPosition[] }
    | { kind: 'target'; target: DocumentTarget | null }
): EditorState {
  if (result.kind === 'positions') {
    return applySelectedRenderedPositions(state, result.positions)
  }

  if (!state.selectedSourceRange || !isCollapsedSourceRange(state.selectedSourceRange)) {
    return state
  }

  return (
    applyDocumentTargetMoveIntent(
      state,
      createDocumentTargetMoveIntent({
        candidateRange: state.selectedSourceRange,
        direction: 'right',
        target: result.target
      })
    ) ?? state
  )
}

export function applySelectedRenderedSelectionBoxes(
  state: EditorState,
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
): EditorState {
  if (state.documentInvisibleSourceTarget) {
    return {
      ...state,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  const whitespaceAnchorRange = createWhitespaceSelectionPlaceholderAnchorRange(
    state,
    selectedRenderedSelectionBoxes
  )
  if (whitespaceAnchorRange) {
    return applyDocumentPlaceholderAnchorRange(state, whitespaceAnchorRange)
  }

  return {
    ...state,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
}

function createWhitespaceSelectionPlaceholderAnchorRange(
  state: EditorState,
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
): SourceRange | null {
  if (selectedRenderedSelectionBoxes.length > 0 || !state.selectedSourceRange) {
    return null
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start === selection.end) {
    return null
  }

  const source = state.workspace.files[state.selectedSourceRange.filePath]?.contents
  if (
    source === undefined ||
    state.selectedSourceRange.filePath !== state.workspace.mainFilePath ||
    source.slice(selection.start, selection.end).trim().length > 0
  ) {
    return null
  }

  const offset = Math.min(
    Math.max(state.documentSelectionFocusOffset ?? selection.end, 0),
    source.length
  )
  return createCollapsedSourceRange({
    source,
    mainFilePath: state.workspace.mainFilePath,
    offset
  })
}

export function shouldRenderDocumentSourceSelectionRange(
  range: SourceRange,
  source: string
): boolean {
  if (isCollapsedSourceRange(range)) {
    return false
  }

  return !isInvisibleWhitespaceRange(range, source)
}

function isInvisibleWhitespaceRange(range: SourceRange, source: string): boolean {
  const start = Math.min(range.start.offset, range.end.offset)
  const end = Math.max(range.start.offset, range.end.offset)
  return start < end && source.slice(start, end).trim().length === 0
}

export function shouldOpenDocumentSelectionLensOnEnter(state: EditorState): boolean {
  if (!state.selectedSourceRange || isCollapsedSourceRange(state.selectedSourceRange)) {
    return false
  }

  return state.selectedRenderedSelectionBoxes.length > 0
}

export function canResolveSelectedRenderedCaret(
  state: EditorState
): state is EditorState & { selectedSourceRange: SourceRange } {
  const mappingWorkspace = createEditorCompileWorkspace(state)
  return (
    canResolveRenderedMappingForPendingSourcePatch(state.pendingSourcePatch) &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === mappingWorkspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === mappingWorkspace.renderGeneration &&
    state.selectedSourceRange !== null &&
    isCollapsedSourceRange(state.selectedSourceRange)
  )
}

export function canResolveSelectedRenderedSelection(
  state: EditorState
): state is EditorState & { selectedSourceRange: SourceRange } {
  const mappingWorkspace = createEditorCompileWorkspace(state)
  return (
    canResolveRenderedMappingForPendingSourcePatch(state.pendingSourcePatch) &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === mappingWorkspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === mappingWorkspace.renderGeneration &&
    state.selectedSourceRange !== null &&
    !isCollapsedSourceRange(state.selectedSourceRange)
  )
}

export const canResolveSelectedRenderedPositions = canResolveSelectedRenderedCaret

function canResolveRenderedMappingForPendingSourcePatch(
  pendingSourcePatch: PendingSourcePatch | null
): boolean {
  return (
    !pendingSourcePatch ||
    isDocumentCompositionPreviewPatch(pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(pendingSourcePatch)
  )
}

export function markEditorCompiling(state: EditorState): EditorState {
  if (state.preview.kind === 'loading') {
    if (state.compileStatus === 'first-render-pending' && state.compileError === null) {
      return state
    }

    return { ...state, compileStatus: 'first-render-pending', compileError: null }
  }

  if (state.compileStatus === 'compiling' && state.compileError === null) {
    return state
  }

  return { ...state, compileStatus: 'compiling', compileError: null }
}

export function markEditorCompileFailed(state: EditorState, compileError: string): EditorState {
  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return markDocumentCompositionPreviewCompileFailed(state, state.pendingSourcePatch)
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.pendingSourcePatch,
      compileError
    )
  }

  const compileStatus: CompileStatus =
    state.preview.kind === 'loading' ? 'first-render-failed' : 'failed'

  if (state.compileStatus === compileStatus && state.compileError === compileError) {
    return state
  }

  return { ...state, compileStatus, compileError }
}

function markDocumentCompositionPreviewCompileFailed(
  state: EditorState,
  patch: DocumentCompositionPreviewPatch
): EditorState {
  if (state.compileStatus !== 'compiling' && state.compileError === null) {
    return state
  }

  return {
    ...state,
    compileStatus: patch.originalCompileStatus,
    compileError: null
  }
}

function markDocumentAnchorPreviewCompileFailed(
  state: EditorState,
  patch: DocumentAnchorPreviewPatch,
  compileError: string
): EditorState {
  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source
  const selectedOffset = Math.max(
    0,
    Math.min(patch.selectedSourceRange.start.offset, committedSource.length)
  )
  const selectedSourceRange = createCollapsedSourceRange({
    source: committedSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: selectedOffset
  })
  const resolvedCompileError = `${DOCUMENT_ANCHOR_PLACEHOLDER_FAILURE} ${compileError}`

  if (
    state.pendingSourcePatch === null &&
    state.source === committedSource &&
    state.compileStatus === 'failed' &&
    state.compileError === resolvedCompileError
  ) {
    return state
  }

  return {
    ...state,
    source: committedSource,
    pendingSourcePatch: null,
    compileStatus: 'failed',
    compileError: resolvedCompileError,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function setEditorMode(state: EditorState, mode: Mode): EditorState {
  if (mode === state.mode) {
    return state
  }

  return {
    ...state,
    mode,
    activeEditingSurface: createActiveEditingSurfaceForModeChange(state, mode)
  }
}

export function activateDocumentEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'document' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'document') {
    return state
  }

  return { ...state, activeEditingSurface: 'document' }
}

export function activateSourceEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'source' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'source') {
    return state
  }

  return { ...state, activeEditingSurface: 'source' }
}

function createActiveEditingSurfaceForModeChange(
  state: EditorState,
  mode: Mode
): EditingSurface {
  if (mode === 'document') {
    return 'document'
  }

  if (mode === 'source') {
    return 'source'
  }

  return state.activeEditingSurface === 'document' ? 'document' : 'source'
}

export function createTestModeSnapshot(state: EditorState): TestModeSnapshot {
  return {
    activeMode: state.mode,
    activeEditingSurface: state.activeEditingSurface,
    compileStatus: state.compileStatus,
    compileError: state.compileError,
    previewKind: state.preview.kind,
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision,
    selectedSourceRange: state.selectedSourceRange,
    selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    mainFilePath: state.workspace.mainFilePath,
    pageMetadata: state.preview.snapshot.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }
}

export function createRenderedEventDetail(state: EditorState): TestModeSnapshot {
  return createTestModeSnapshot(state)
}

export function emitRenderedEvent(
  target: { dispatchEvent(event: Event): boolean | void },
  detail: TestModeSnapshot
): boolean | void {
  return target.dispatchEvent(createRenderedEvent(detail))
}

function createScaffoldPreview(
  workspace: WorkspaceState,
  source: string
): { workspace: WorkspaceState; preview: PreviewState } {
  const { workspace: renderedWorkspace, snapshot } = recordSuccessfulRender(workspace, {
    pages: scaffoldPages
  })

  return {
    workspace: renderedWorkspace,
    preview: {
      kind: 'scaffold',
      lines: extractPreviewLines(source),
      svgPages: [],
      snapshot
    }
  }
}

function createLoadingPreview(workspace: WorkspaceState): PreviewState {
  return {
    kind: 'loading',
    lines: [],
    svgPages: [],
    snapshot: {
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision,
      pages: []
    }
  }
}

function extractPreviewLines(source: string): string[] {
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function createRenderedEvent(detail: TestModeSnapshot): CustomEvent<TestModeSnapshot> {
  if (typeof CustomEvent === 'function') {
    return new CustomEvent<TestModeSnapshot>(TYLINA_RENDERED_EVENT, { detail })
  }

  return { type: TYLINA_RENDERED_EVENT, detail } as CustomEvent<TestModeSnapshot>
}

function applyDocumentSourceReplacement(
  state: EditorState,
  replacement: string,
  replacementSelection = createEditableDocumentSelection(state),
  {
    historyGroup
  }: {
    historyGroup?: string
  } = {}
): EditorState {
  if (!replacementSelection) {
    return state
  }

  const nextSource =
    state.source.slice(0, replacementSelection.start) +
    replacement +
    state.source.slice(replacementSelection.end)

  if (nextSource === state.source) {
    return state
  }

  const caretOffset = replacementSelection.start + replacement.length
  const selectedSourceRange = createCollapsedSourceRange({
    source: nextSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: caretOffset
  })

  const anchorSource =
    createDocumentAnchorPreviewSource(nextSource, selectedSourceRange) ??
    createDocumentTrailingWhitespaceAnchorPreviewSource(nextSource, selectedSourceRange)

  return applyEditorSourcePatch(state, {
    selectedSourceRange,
    source: nextSource,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource,
          ...(historyGroup ? { historyGroup } : {})
        }
      : {
          selectedSourceRange,
          ...(historyGroup ? { historyGroup } : {})
        }
  })
}

function applyDocumentTargetCaretRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  const anchorSource = createDocumentAnchorPreviewSource(state.source, selectedSourceRange)
  return {
    ...state,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource
        }
      : state.pendingSourcePatch?.kind === 'document-anchor-preview'
        ? null
        : state.pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentTextCaretRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  return {
    ...state,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function createPendingSourcePatchAfterClearingDocumentAnchor(
  state: EditorState,
  selectedSourceRange: SourceRange | null
): PendingSourcePatch | null {
  if (!isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return state.pendingSourcePatch
  }

  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source
  if (committedSource === state.source) {
    return null
  }

  return {
    selectedSourceRange,
    ...(state.pendingSourcePatch.historyGroup
      ? { historyGroup: state.pendingSourcePatch.historyGroup }
      : {})
  }
}

function applyDocumentPlaceholderAnchorRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  const anchorSource = createDocumentPlaceholderAnchorPreviewSource(
    state.source,
    selectedSourceRange
  )
  return {
    ...state,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource
        }
      : state.pendingSourcePatch?.kind === 'document-anchor-preview'
        ? null
        : state.pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function createDocumentPlaceholderAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  const anchorSource = createDocumentAnchorPreviewSource(source, selectedSourceRange)
  if (anchorSource) {
    return anchorSource
  }

  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  return source.slice(0, offset) + DOCUMENT_ANCHOR_PLACEHOLDER + source.slice(offset)
}

function createDocumentTrailingWhitespaceAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  if (!isHorizontalWhitespace(source.slice(previousSourceOffset(source, offset), offset))) {
    return null
  }

  const lineAfterCaret = source.slice(offset, lineEndOffset(source, offset))
  if (lineAfterCaret.trim().length > 0) {
    return null
  }

  return createDocumentPlaceholderAnchorPreviewSource(source, selectedSourceRange)
}

function isHorizontalWhitespace(value: string): boolean {
  return (
    value.length > 0 &&
    [...value].every((character) => character === ' ' || character === '\t')
  )
}

function createDocumentAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  const anchorPreviewKind = emptyDocumentStructureAnchorPreviewKind(source, offset)
  if (!anchorPreviewKind) {
    return null
  }

  const anchorText =
    anchorPreviewKind === 'term-list'
      ? `${DOCUMENT_ANCHOR_PLACEHOLDER}: `
      : DOCUMENT_ANCHOR_PLACEHOLDER
  return source.slice(0, offset) + anchorText + source.slice(offset)
}

type EmptyDocumentStructureAnchorPreviewKind = 'plain-text-slot' | 'term-list'

function emptyDocumentStructureAnchorPreviewKind(
  source: string,
  offset: number
): EmptyDocumentStructureAnchorPreviewKind | null {
  const lineStart = lineStartOffset(source, offset)
  const lineEnd = lineEndOffset(source, offset)
  const lineBeforeCaret = source.slice(lineStart, offset)
  const lineAfterCaret = source.slice(offset, lineEnd)
  if (lineAfterCaret.trim().length > 0) {
    return null
  }

  if (/^[ \t]*\/[ \t]+$/u.test(lineBeforeCaret)) {
    return 'term-list'
  }

  if (/^[ \t]*$/u.test(lineBeforeCaret) && /^[ \t]*$/u.test(lineAfterCaret)) {
    return 'plain-text-slot'
  }

  return /^(?:[ \t]*=+[ \t]+|[ \t]*[-+][ \t]+)$/u.test(lineBeforeCaret)
    ? 'plain-text-slot'
    : null
}

function createEmptyDocumentStructureBackspaceDegradeRange(
  source: string,
  offset: number
): SourceSelection | null {
  const lineStart = lineStartOffset(source, offset)
  const lineEnd = lineEndOffset(source, offset)
  if (source.slice(offset, lineEnd).trim().length > 0) {
    return null
  }

  const lineBeforeCaret = source.slice(lineStart, offset)
  const markerMatch = lineBeforeCaret.match(/^([ \t]*)(?:=+|[-+/])[ \t]+$/u)
  if (!markerMatch) {
    return null
  }

  const indentationLength = markerMatch[1]?.length ?? 0
  return {
    start: lineStart + indentationLength,
    end: offset
  }
}

function applyEditorSourcePatch(
  state: EditorState,
  {
    source,
    selectedSourceRange,
    pendingSourcePatch
  }: {
    source: string
    selectedSourceRange: SourceRange | null
    pendingSourcePatch?: PendingSourcePatch | null
  }
): EditorState {
  if (pendingSourcePatch) {
    return {
      ...state,
      source,
      pendingSourcePatch,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: state.workspace.mainFilePath,
      before: state.source,
      after: source
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange
    }
  })

  return applyEditorSourceResult(state, {
    source,
    workspace,
    history,
    selectedSourceRange
  })
}

function applyEditorSourceResult(
  state: EditorState,
  {
    source,
    workspace,
    history,
    selectedSourceRange
  }: {
    source: string
    workspace: WorkspaceState
    history: HistoryState
    selectedSourceRange: SourceRange | null
  }
): EditorState {
  if (state.preview.kind === 'typst') {
    return {
      ...state,
      source,
      workspace,
      history,
      pendingSourcePatch: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  if (state.preview.kind === 'loading') {
    return {
      ...state,
      source,
      workspace,
      history,
      pendingSourcePatch: null,
      compileStatus: 'first-render-pending',
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      preview: createLoadingPreview(workspace)
    }
  }

  const rendered = createScaffoldPreview(workspace, source)

  return {
    ...state,
    source,
    workspace: rendered.workspace,
    history,
    pendingSourcePatch: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

function commitPendingSourcePatch(state: EditorState): EditorState {
  if (!state.pendingSourcePatch) {
    return state
  }

  if (
    isSourceLensPreviewPatch(state.pendingSourcePatch) ||
    isDocumentCompositionPreviewPatch(state.pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return state
  }

  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source
  if (committedSource === state.source) {
    return { ...state, pendingSourcePatch: null }
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: state.workspace.mainFilePath,
      before: committedSource,
      after: state.source
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange: state.pendingSourcePatch.selectedSourceRange
    },
    historyGroup: state.pendingSourcePatch.historyGroup
  })

  return {
    ...state,
    workspace,
    history,
    pendingSourcePatch: null,
    selectedSourceRange: state.pendingSourcePatch.selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null
  }
}

function isSourceLensPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is SourceLensPreviewPatch {
  return pendingSourcePatch?.kind === 'source-lens-preview'
}

function isDocumentCompositionPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is DocumentCompositionPreviewPatch {
  return pendingSourcePatch?.kind === 'document-composition-preview'
}

function isDocumentAnchorPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is DocumentAnchorPreviewPatch {
  return pendingSourcePatch?.kind === 'document-anchor-preview'
}

function isCompileOnlyPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is CompileOnlyPreviewPatch {
  return (
    isSourceLensPreviewPatch(pendingSourcePatch) ||
    isDocumentCompositionPreviewPatch(pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(pendingSourcePatch)
  )
}

function commitDocumentCompositionPreview(state: EditorState, text: string): EditorState {
  if (!isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  if (!text) {
    return applyDocumentCompositionCancel(state)
  }

  const patch = state.pendingSourcePatch
  const selection = createSourceSelectionForRange({
    source: patch.originalSource,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: patch.sourceRange
  })

  if (!selection) {
    return applyDocumentCompositionCancel(state)
  }

  const source =
    patch.originalSource.slice(0, selection.start) +
    text +
    patch.originalSource.slice(selection.end)
  const selectedSourceRange = createCollapsedSourceRange({
    source,
    mainFilePath: state.workspace.mainFilePath,
    offset: selection.start + text.length
  })

  return {
    ...state,
    source,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch:
      source === patch.originalSource
        ? null
        : {
            selectedSourceRange
          },
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: patch.originalPreview
  }
}

function replacePendingSourceDraft(state: EditorState, source: string): EditorState {
  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source

  return {
    ...state,
    source,
    pendingSourcePatch:
      source === committedSource
        ? null
        : {
            selectedSourceRange: null
          },
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function isCollapsedSourceRange(range: SourceRange): boolean {
  return range.start.offset === range.end.offset
}

function isSameSourceRange(left: SourceRange | null, right: SourceRange | null): boolean {
  if (left === right) {
    return true
  }

  if (!left || !right) {
    return false
  }

  return (
    left.filePath === right.filePath &&
    left.start.path === right.start.path &&
    left.start.offset === right.start.offset &&
    left.end.path === right.end.path &&
    left.end.offset === right.end.offset
  )
}

function createHistorySourceRange({
  transaction,
  source,
  mainFilePath,
  direction
}: {
  transaction: HistoryTransaction
  source: string
  mainFilePath: string
  direction: 'undo' | 'redo'
}): SourceRange | null {
  if (transaction.patch.path !== mainFilePath) {
    return null
  }

  if (direction === 'redo') {
    const selectedSourceRange = transaction.viewState?.selectedSourceRange ?? null
    if (
      createSourceSelectionForRange({
        source,
        mainFilePath,
        selectedSourceRange
      })
    ) {
      return selectedSourceRange
    }
  }

  return createCollapsedSourceRange({
    source,
    mainFilePath,
    offset: Math.min(
      commonPrefixOffset(transaction.patch.before, transaction.patch.after),
      source.length
    )
  })
}

function createEditableDocumentSelection(state: EditorState): SourceSelection | null {
  if (!isDocumentEditingSurfaceActive(state)) {
    return null
  }

  if (state.documentInvisibleSourceTarget) {
    return null
  }

  return createSourceSelectionForRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: state.selectedSourceRange
  })
}

function createDocumentTextRunSelection({
  source,
  focusRange
}: {
  source: string
  focusRange: SourceRange
}): SourceSelection | null {
  const seed = createTextRunSeed(source, focusRange)
  if (!seed) {
    return null
  }

  let start = seed.start
  let end = seed.end

  while (start > 0) {
    const previous = previousSourceCharacter(source, start)
    if (!previous || createTextRunKind(previous.character) !== seed.kind) {
      break
    }
    start = previous.start
  }

  while (end < source.length) {
    const next = sourceCharacterAt(source, end)
    if (!next || createTextRunKind(next.character) !== seed.kind) {
      break
    }
    end = next.end
  }

  return start < end ? { start, end } : null
}

function createTextRunSeed(
  source: string,
  focusRange: SourceRange
): (SourceCharacter & { kind: TextRunKind }) | null {
  const offsets = [
    focusRange.start.offset,
    focusRange.end.offset,
    previousSourceOffset(source, focusRange.start.offset),
    previousSourceOffset(source, focusRange.end.offset)
  ]

  for (const offset of offsets) {
    const character = sourceCharacterAt(source, offset)
    const kind = character ? createTextRunKind(character.character) : null
    if (character && kind) {
      return { ...character, kind }
    }
  }

  return null
}

type TextRunKind = 'identifier' | 'cjk'

interface SourceCharacter {
  character: string
  start: number
  end: number
}

function sourceCharacterAt(source: string, offset: number): SourceCharacter | null {
  if (offset < 0 || offset >= source.length) {
    return null
  }

  const character = Array.from(source.slice(offset)).at(0)
  return character ? { character, start: offset, end: offset + character.length } : null
}

function previousSourceCharacter(source: string, offset: number): SourceCharacter | null {
  if (offset <= 0) {
    return null
  }

  const start = previousSourceOffset(source, offset)
  const character = source.slice(start, offset)
  return character ? { character, start, end: offset } : null
}

function createTextRunKind(character: string): TextRunKind | null {
  if (isCjkTextCharacter(character)) {
    return 'cjk'
  }

  return isIdentifierTextCharacter(character) ? 'identifier' : null
}

function isCjkTextCharacter(character: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character)
}

function isIdentifierTextCharacter(character: string): boolean {
  return /[\p{Letter}\p{Number}_-]/u.test(character) && !isCjkTextCharacter(character)
}

function createCollapsedSourceRange({
  source,
  mainFilePath,
  offset
}: {
  source: string
  mainFilePath: string
  offset: number
}): SourceRange {
  const position = createSourcePositionForOffset({ source, path: mainFilePath, offset })

  return {
    filePath: mainFilePath,
    start: position,
    end: { ...position }
  }
}

function createSourcePositionForOffset({
  source,
  path,
  offset
}: {
  source: string
  path: string
  offset: number
}): SourcePosition {
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path,
    line: countLineBreaks(prefix),
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}

function countLineBreaks(text: string): number {
  let count = 0
  for (const character of text) {
    if (character === '\n') {
      count += 1
    }
  }
  return count
}

function previousSourceOffset(source: string, offset: number): number {
  const previous = Array.from(source.slice(0, offset)).at(-1)
  return previous ? offset - previous.length : offset
}

function nextSourceOffset(source: string, offset: number): number {
  const next = Array.from(source.slice(offset)).at(0)
  return next ? offset + next.length : offset
}

interface IndexedSourceCharacter {
  character: string
  start: number
  end: number
}

type SourceBoundaryKind = 'whitespace' | 'identifier' | 'cjk' | 'punctuation'

function previousDocumentWordBoundaryOffset(source: string, offset: number): number {
  const characters = createIndexedSourceCharacters(source)
  let index = findCharacterIndexBeforeOffset(characters, offset)
  if (index === -1) {
    return offset
  }

  if (createSourceBoundaryKind(characters, index) === 'whitespace') {
    index = skipSourceBoundaryKindLeft(characters, index, 'whitespace')
    if (index === -1) {
      return 0
    }
  }

  const kind = createSourceBoundaryKind(characters, index)
  return characters[skipSourceBoundaryKindLeft(characters, index, kind) + 1]?.start ?? 0
}

function nextDocumentWordBoundaryOffset(source: string, offset: number): number {
  const characters = createIndexedSourceCharacters(source)
  let index = findCharacterIndexAtOrAfterOffset(characters, offset)
  if (index === -1) {
    return offset
  }

  if (createSourceBoundaryKind(characters, index) === 'whitespace') {
    index = skipSourceBoundaryKindRight(characters, index, 'whitespace')
    if (index >= characters.length) {
      return source.length
    }
  }

  const kind = createSourceBoundaryKind(characters, index)
  return characters[skipSourceBoundaryKindRight(characters, index, kind) - 1]?.end ?? source.length
}

function createIndexedSourceCharacters(source: string): IndexedSourceCharacter[] {
  const characters: IndexedSourceCharacter[] = []
  let offset = 0
  for (const character of source) {
    const end = offset + character.length
    characters.push({ character, start: offset, end })
    offset = end
  }
  return characters
}

function findCharacterIndexBeforeOffset(
  characters: IndexedSourceCharacter[],
  offset: number
): number {
  for (let index = characters.length - 1; index >= 0; index -= 1) {
    if (characters[index].start < offset) {
      return index
    }
  }
  return -1
}

function findCharacterIndexAtOrAfterOffset(
  characters: IndexedSourceCharacter[],
  offset: number
): number {
  const index = characters.findIndex((character) => character.start >= offset)
  return index === -1 ? -1 : index
}

function skipSourceBoundaryKindLeft(
  characters: IndexedSourceCharacter[],
  index: number,
  kind: SourceBoundaryKind
): number {
  let current = index
  while (current >= 0 && createSourceBoundaryKind(characters, current) === kind) {
    current -= 1
  }
  return current
}

function skipSourceBoundaryKindRight(
  characters: IndexedSourceCharacter[],
  index: number,
  kind: SourceBoundaryKind
): number {
  let current = index
  while (
    current < characters.length &&
    createSourceBoundaryKind(characters, current) === kind
  ) {
    current += 1
  }
  return current
}

function createSourceBoundaryKind(
  characters: IndexedSourceCharacter[],
  index: number
): SourceBoundaryKind {
  const character = characters[index].character

  if (isSourceWhitespace(character)) {
    return 'whitespace'
  }

  if (isCjkSourceCharacter(character)) {
    return 'cjk'
  }

  if (isIdentifierSourceCharacter(characters, index)) {
    return 'identifier'
  }

  return 'punctuation'
}

function isSourceWhitespace(character: string): boolean {
  return /\s/u.test(character)
}

function isCjkSourceCharacter(character: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
    character
  )
}

function isIdentifierSourceCharacter(
  characters: IndexedSourceCharacter[],
  index: number
): boolean {
  const character = characters[index].character
  if (/[\p{L}\p{N}_]/u.test(character)) {
    return true
  }

  if (character !== '-') {
    return false
  }

  const previous = characters[index - 1]?.character
  const next = characters[index + 1]?.character
  return Boolean(
    previous &&
      next &&
      isIdentifierNeighborSourceCharacter(previous) &&
      isIdentifierNeighborSourceCharacter(next)
  )
}

function isIdentifierNeighborSourceCharacter(character: string): boolean {
  return /[\p{L}\p{N}_]/u.test(character) && !isCjkSourceCharacter(character)
}

function sourceOffsetOnAdjacentLine(
  source: string,
  offset: number,
  direction: 'up' | 'down'
): number {
  const currentStart = lineStartOffset(source, offset)
  const currentEnd = lineEndOffset(source, offset)
  const column = offset - currentStart

  if (direction === 'up') {
    if (currentStart === 0) {
      return offset
    }

    const previousEnd = currentStart - 1
    const previousStart = lineStartOffset(source, previousEnd)
    return sourceOffsetAtColumn(source, previousStart, previousEnd, column)
  }

  if (currentEnd >= source.length) {
    return offset
  }

  const nextStart = currentEnd + 1
  const nextEnd = lineEndOffset(source, nextStart)
  return sourceOffsetAtColumn(source, nextStart, nextEnd, column)
}

function lineStartOffset(source: string, offset: number): number {
  return source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
}

function lineEndOffset(source: string, offset: number): number {
  const end = source.indexOf('\n', offset)
  return end === -1 ? source.length : end
}

function sourceOffsetAtColumn(
  source: string,
  lineStart: number,
  lineEnd: number,
  column: number
): number {
  let offset = lineStart
  let currentColumn = 0
  while (offset < lineEnd && currentColumn < column) {
    const nextOffset = nextSourceOffset(source, offset)
    if (nextOffset === offset || nextOffset > lineEnd) {
      break
    }
    currentColumn += nextOffset - offset
    offset = nextOffset
  }

  return offset
}

interface DocumentTextInputIntent {
  replacement: string
  selection: SourceSelection
  historyGroup?: string
}

function createDocumentTextInputIntent(
  source: string,
  selection: SourceSelection,
  text: string
): DocumentTextInputIntent {
  const structureMarkerIntent = createDocumentStructureMarkerInputIntent(
    source,
    selection,
    text
  )
  if (structureMarkerIntent) {
    return structureMarkerIntent
  }

  return {
    replacement: text,
    selection,
    historyGroup: isOrdinaryDocumentTextInput(text)
      ? DOCUMENT_TEXT_INPUT_HISTORY_GROUP
      : undefined
  }
}

function createDocumentStructureMarkerInputIntent(
  source: string,
  selection: SourceSelection,
  text: string
): DocumentTextInputIntent | null {
  if (selection.start !== selection.end || !isDocumentStructureMarkerInput(text)) {
    return null
  }

  const lineStart = lineStartOffset(source, selection.start)
  const lineEnd = lineEndOffset(source, selection.start)
  if (text === '=') {
    const headingUpgrade = createHeadingLevelUpgradeInputIntent({
      source,
      selection,
      lineStart,
      lineEnd
    })
    if (headingUpgrade) {
      return headingUpgrade
    }
  }

  if (!isDocumentLinePrefixEditableAsStructure(source, lineStart, selection.start)) {
    return null
  }

  return {
    replacement: `${text} `,
    selection
  }
}

function createHeadingLevelUpgradeInputIntent({
  source,
  selection,
  lineStart,
  lineEnd
}: {
  source: string
  selection: SourceSelection
  lineStart: number
  lineEnd: number
}): DocumentTextInputIntent | null {
  const line = source.slice(lineStart, lineEnd)
  const markerLength = headingMarkerLength(line)
  if (markerLength === 0) {
    return null
  }

  const textStart = firstNonWhitespaceOffset(source, lineStart + markerLength, lineEnd)
  if (selection.start !== textStart) {
    return null
  }

  return {
    replacement: `${'='.repeat(markerLength + 1)} `,
    selection: {
      start: lineStart,
      end: textStart
    }
  }
}

function isDocumentStructureMarkerInput(text: string): boolean {
  return text === '=' || text === '-' || text === '+' || text === '/'
}

function isDocumentLinePrefixEditableAsStructure(
  source: string,
  lineStart: number,
  offset: number
): boolean {
  return /^[ \t]*$/u.test(source.slice(lineStart, offset))
}

function headingMarkerLength(line: string): number {
  let length = 0
  while (line[length] === '=') {
    length += 1
  }
  return length
}

function firstNonWhitespaceOffset(source: string, start: number, end: number): number {
  let offset = start
  while (offset < end) {
    const next = Array.from(source.slice(offset, end)).at(0)
    if (!next || !/[ \t]/u.test(next)) {
      break
    }
    offset += next.length
  }
  return offset
}

function isOrdinaryDocumentTextInput(text: string): boolean {
  return !text.includes('\n') && Array.from(text).length === 1
}

function commonPrefixOffset(left: string, right: string): number {
  let offset = 0

  while (offset < left.length && offset < right.length) {
    const leftCharacter = Array.from(left.slice(offset)).at(0)
    const rightCharacter = Array.from(right.slice(offset)).at(0)
    if (!leftCharacter || leftCharacter !== rightCharacter) {
      break
    }

    offset += leftCharacter.length
  }

  return offset
}
