export interface PagePoint {
  x: number
  y: number
}

export interface PageSize {
  width: number
  height: number
}

export interface RenderedHit {
  pageIndex: number
  pagePoint: PagePoint
  pageSize: PageSize
  pageOffset: PagePoint
  renderGeneration: number
  sourceRevision: number
}

export interface SourcePosition {
  path: string
  offset: number
  line: number
  column: number
}

export interface SourceRange {
  filePath: string
  start: SourcePosition
  end: SourcePosition
}

export type DocumentTargetKind = 'text' | 'visibleStructure' | 'invisibleSource' | 'providerCoarse'

export type DocumentTargetDirection = 'left' | 'right' | 'up' | 'down'
export type DocumentTargetIntent = 'delete'

export interface DocumentTargetContext {
  selectedStartOffset: number
  selectedEndOffset: number
  originStartOffset?: number | null
  originEndOffset?: number | null
  direction: DocumentTargetDirection
  intent?: DocumentTargetIntent | null
}

export interface DocumentTarget {
  kind: DocumentTargetKind
  range: SourceRange
}

export interface DocumentIntelligenceProvider {
  resolveSourceRangeForHit(hit: RenderedHit): Promise<SourceRange | null> | SourceRange | null
}

export interface WorkspaceFile {
  path: string
  contents: string
}

export interface WorkspaceResource {
  path: string
  kind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
  contentsBase64?: string
}

export interface WorkspaceState {
  rootPath: string
  mainFilePath: string
  files: Record<string, WorkspaceFile>
  resources: Record<string, WorkspaceResource>
  sourceRevision: number
  renderGeneration: number
}

export interface RenderedPageMetadata {
  pageIndex: number
  pageSize: PageSize
  pageOffset: PagePoint
}

export interface RenderSnapshot {
  renderGeneration: number
  sourceRevision: number
  pages: RenderedPageMetadata[]
}

export interface IncrementalSvgFrame {
  sourceRevision: number
  frameKind: 'new' | 'diff-v1'
  byteLength: number
  frameBase64: string
}

export interface SourcePatch {
  path: string
  before: string
  after: string
}

export interface HistoryViewState {
  mode?: 'document' | 'source' | 'split'
  selectedSourceRange?: SourceRange | null
  scrollTop?: number
}

export interface SourcePatchTransaction {
  kind: 'source-patch'
  patch: SourcePatch
  viewState?: HistoryViewState
  historyGroup?: string
}

export type HistoryTransaction = SourcePatchTransaction

export interface HistoryState {
  undoStack: HistoryTransaction[]
  redoStack: HistoryTransaction[]
}

export type SourceRangeResolution =
  | { status: 'resolved'; range: SourceRange }
  | { status: 'no-hit' }
  | { status: 'provider-unavailable' }
  | {
      status: 'stale-render'
      hitRenderGeneration: number
      currentRenderGeneration: number
      hitSourceRevision: number
      currentSourceRevision: number
    }

export type RenderedHitInput = RenderedHit & Record<string, unknown>

export function createHistoryState(): HistoryState {
  return {
    undoStack: [],
    redoStack: []
  }
}

export function createWorkspaceState({
  rootPath,
  mainFilePath,
  files,
  resources = {}
}: {
  rootPath: string
  mainFilePath: string
  files: Record<string, string>
  resources?: Record<string, WorkspaceResource>
}): WorkspaceState {
  const workspaceFiles = Object.fromEntries(
    Object.entries(files).map(([path, contents]) => [path, { path, contents }])
  )

  return {
    rootPath,
    mainFilePath,
    files: workspaceFiles,
    resources,
    sourceRevision: 0,
    renderGeneration: 0
  }
}

export function updateWorkspaceFile(
  workspace: WorkspaceState,
  file: WorkspaceFile
): WorkspaceState {
  if (workspace.files[file.path]?.contents === file.contents) {
    return workspace
  }

  return {
    ...workspace,
    files: {
      ...workspace.files,
      [file.path]: { ...file }
    },
    sourceRevision: workspace.sourceRevision + 1
  }
}

export function applySourcePatchTransaction({
  workspace,
  history,
  patch,
  viewState,
  historyGroup
}: {
  workspace: WorkspaceState
  history: HistoryState
  patch: SourcePatch
  viewState?: HistoryViewState
  historyGroup?: string
}): { workspace: WorkspaceState; history: HistoryState } {
  if (patch.before === patch.after) {
    return { workspace, history }
  }

  assertCurrentContents(workspace, patch.path, patch.before)

  const transaction: SourcePatchTransaction = {
    kind: 'source-patch',
    patch: { ...patch },
    viewState,
    ...(historyGroup ? { historyGroup } : {})
  }
  const previousTransaction = history.undoStack.at(-1)
  const undoStack =
    historyGroup && canMergeSourcePatchTransaction(previousTransaction, transaction)
      ? [
          ...history.undoStack.slice(0, -1),
          mergeSourcePatchTransaction(previousTransaction, transaction)
        ]
      : [...history.undoStack, transaction]

  return {
    workspace: updateWorkspaceFile(workspace, {
      path: patch.path,
      contents: patch.after
    }),
    history: {
      undoStack,
      redoStack: []
    }
  }
}

export function undoHistoryTransaction({
  workspace,
  history
}: {
  workspace: WorkspaceState
  history: HistoryState
}): { workspace: WorkspaceState; history: HistoryState } {
  const transaction = history.undoStack.at(-1)

  if (!transaction) {
    return { workspace, history }
  }

  return {
    workspace: applyTransactionDirection(workspace, transaction, 'undo'),
    history: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: [...history.redoStack, transaction]
    }
  }
}

export function redoHistoryTransaction({
  workspace,
  history
}: {
  workspace: WorkspaceState
  history: HistoryState
}): { workspace: WorkspaceState; history: HistoryState } {
  const transaction = history.redoStack.at(-1)

  if (!transaction) {
    return { workspace, history }
  }

  return {
    workspace: applyTransactionDirection(workspace, transaction, 'redo'),
    history: {
      undoStack: [...history.undoStack, transaction],
      redoStack: history.redoStack.slice(0, -1)
    }
  }
}

export function recordSuccessfulRender(
  workspace: WorkspaceState,
  renderResult: { pages: RenderedPageMetadata[] }
): { workspace: WorkspaceState; snapshot: RenderSnapshot } {
  const renderGeneration = workspace.renderGeneration + 1
  const snapshot: RenderSnapshot = {
    renderGeneration,
    sourceRevision: workspace.sourceRevision,
    pages: renderResult.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }

  return {
    workspace: {
      ...workspace,
      renderGeneration
    },
    snapshot
  }
}

function applyTransactionDirection(
  workspace: WorkspaceState,
  transaction: HistoryTransaction,
  direction: 'undo' | 'redo'
): WorkspaceState {
  const contents = direction === 'undo' ? transaction.patch.before : transaction.patch.after

  return updateWorkspaceFile(workspace, {
    path: transaction.patch.path,
    contents
  })
}

function assertCurrentContents(
  workspace: WorkspaceState,
  path: string,
  expectedContents: string
): void {
  const actualContents = workspace.files[path]?.contents

  if (actualContents !== expectedContents) {
    throw new Error(`Cannot apply source patch because ${path} does not match expected contents`)
  }
}

function canMergeSourcePatchTransaction(
  previous: HistoryTransaction | undefined,
  next: SourcePatchTransaction
): previous is SourcePatchTransaction {
  const previousSelection = previous?.viewState?.selectedSourceRange

  return (
    previous?.kind === 'source-patch' &&
    previous.historyGroup === next.historyGroup &&
    previous.patch.path === next.patch.path &&
    previous.patch.after === next.patch.before &&
    previousSelection?.filePath === next.patch.path &&
    previousSelection.start.path === next.patch.path &&
    previousSelection.end.path === next.patch.path &&
    previousSelection.start.offset === previousSelection.end.offset &&
    previousSelection.start.offset === sourcePatchChangedStart(next.patch)
  )
}

function mergeSourcePatchTransaction(
  previous: SourcePatchTransaction,
  next: SourcePatchTransaction
): SourcePatchTransaction {
  return {
    ...previous,
    patch: {
      path: previous.patch.path,
      before: previous.patch.before,
      after: next.patch.after
    },
    viewState: next.viewState
  }
}

function sourcePatchChangedStart(patch: SourcePatch): number {
  let offset = 0

  while (
    offset < patch.before.length &&
    offset < patch.after.length &&
    patch.before[offset] === patch.after[offset]
  ) {
    offset += 1
  }

  return offset
}

export function createRenderedHitForSnapshot(
  snapshot: RenderSnapshot,
  hit: {
    pageIndex: number
    pagePoint: PagePoint
  }
): RenderedHit {
  const page = snapshot.pages.find((candidate) => candidate.pageIndex === hit.pageIndex)

  if (!page) {
    throw new Error(`No rendered page metadata for page ${hit.pageIndex}`)
  }

  return createRenderedHit({
    pageIndex: hit.pageIndex,
    pagePoint: hit.pagePoint,
    pageSize: page.pageSize,
    pageOffset: page.pageOffset,
    renderGeneration: snapshot.renderGeneration,
    sourceRevision: snapshot.sourceRevision
  })
}

const forbiddenRenderedHitFields = [
  'textContent',
  'visibleText',
  'domTextIndex',
  'domTextOffset',
  'svgText',
  'textIndex'
]

export function createRenderedHit(input: RenderedHitInput): RenderedHit {
  for (const field of forbiddenRenderedHitFields) {
    if (field in input) {
      throw new Error(`Rendered hit must not include ${field}`)
    }
  }

  return {
    pageIndex: input.pageIndex,
    pagePoint: { ...input.pagePoint },
    pageSize: { ...input.pageSize },
    pageOffset: { ...input.pageOffset },
    renderGeneration: input.renderGeneration,
    sourceRevision: input.sourceRevision
  }
}

export async function resolveSourceRangeForHit({
  provider,
  hit,
  currentRenderGeneration,
  currentSourceRevision
}: {
  provider: DocumentIntelligenceProvider | null
  hit: RenderedHit
  currentRenderGeneration: number
  currentSourceRevision: number
}): Promise<SourceRangeResolution> {
  if (
    hit.renderGeneration !== currentRenderGeneration ||
    hit.sourceRevision !== currentSourceRevision
  ) {
    return {
      status: 'stale-render',
      hitRenderGeneration: hit.renderGeneration,
      currentRenderGeneration,
      hitSourceRevision: hit.sourceRevision,
      currentSourceRevision
    }
  }

  if (!provider) {
    return { status: 'provider-unavailable' }
  }

  const range = await provider.resolveSourceRangeForHit(hit)

  if (!range) {
    return { status: 'no-hit' }
  }

  return { status: 'resolved', range }
}
