import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type {
  Disposable,
  SourceTextChange
} from '../editor/source-repository/types'
import { isSameSourceRange } from '../editor/source-range'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import {
  readActiveMonacoCommandSelection,
  type ActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import type { DocumentPasteTargetSnapshot } from './document-paste-plan'

export type ClipboardPasteSurface = 'document' | 'source' | 'preamble' | 'lens'

export type MarkdownPasteTarget =
  | (DocumentPasteTargetSnapshot & {
      surface: 'document'
      expectedRange: NonNullable<EditorState['selectedSourceRange']>
      trackedTarget: TrackedDocumentPasteTarget | null
    })
  | {
      surface: 'source' | 'preamble' | 'lens'
      workspace: WorkspaceState
      filePath: string
      start: number
      end: number
      localStart: number
      localEnd: number
      expectedValue: string
      expectedRevision: number
    }

export interface TrackedDocumentPasteTarget {
  current(): DocumentPasteTargetSnapshot | null
  dispose(): void
}

export function captureMarkdownPasteTarget({
  surface,
  state,
  getState,
  sourceLensLanguageContext,
  repository
}: {
  surface: ClipboardPasteSurface
  state: EditorState
  getState: () => EditorState
  sourceLensLanguageContext: SourceLensLanguageContext | null
  repository?: MonacoWorkspaceSourceRepository
}): MarkdownPasteTarget | null {
  if (surface === 'document') {
    const range = state.selectedSourceRange
    const file = range ? state.workspace.files[range.filePath] : null
    if (!range || !file) return null
    return {
      surface,
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath: range.filePath,
      start: range.start.offset,
      end: range.end.offset,
      expectedSource: file.contents,
      expectedRevision: state.workspace.sourceRevision,
      expectedRange: range,
      trackedTarget: repository
        ? createTrackedDocumentPasteTarget({ state, getState, repository, range })
        : null
    }
  }

  const monacoSelection = readActiveMonacoCommandSelection()
  if (!monacoSelection || monacoSelection.surface !== surface) return null
  if (surface === 'lens') {
    return captureLensMarkdownPasteTarget(
      state,
      monacoSelection,
      sourceLensLanguageContext
    )
  }
  if (
    !monacoSelection.filePath ||
    !state.workspace.files[monacoSelection.filePath]
  ) return null
  return {
    surface,
    workspace: workspaceWithSource(
      state.workspace,
      monacoSelection.filePath,
      monacoSelection.value
    ),
    filePath: monacoSelection.filePath,
    start: monacoSelection.start,
    end: monacoSelection.end,
    localStart: monacoSelection.start,
    localEnd: monacoSelection.end,
    expectedValue: monacoSelection.value,
    expectedRevision: state.workspace.sourceRevision
  }
}

export function currentDocumentPasteTarget(
  target: Extract<MarkdownPasteTarget, { surface: 'document' }>,
  state: EditorState
): DocumentPasteTargetSnapshot | null {
  if (target.trackedTarget) return target.trackedTarget.current()
  return (
    state.workspace.sourceRevision === target.expectedRevision &&
    state.workspace.files[target.filePath]?.contents === target.expectedSource &&
    isSameSourceRange(state.selectedSourceRange, target.expectedRange)
  ) ? target : null
}

export function isMarkdownPasteTargetCurrent(
  target: MarkdownPasteTarget,
  state: EditorState
): boolean {
  if (target.surface === 'document') {
    return currentDocumentPasteTarget(target, state) !== null
  }
  const monacoSelection = readActiveMonacoCommandSelection()
  return Boolean(
    monacoSelection &&
    monacoSelection.surface === target.surface &&
    monacoSelection.value === target.expectedValue &&
    monacoSelection.start === target.localStart &&
    monacoSelection.end === target.localEnd &&
    (target.surface === 'lens' ||
      state.workspace.sourceRevision === target.expectedRevision)
  )
}

export function disposeMarkdownPasteTarget(target: MarkdownPasteTarget): void {
  if (target.surface === 'document') target.trackedTarget?.dispose()
}

export function isSameDocumentPasteTargetSnapshot(
  left: DocumentPasteTargetSnapshot,
  right: DocumentPasteTargetSnapshot
): boolean {
  return (
    left.workspace.rootPath === right.workspace.rootPath &&
    left.workspace.mainFilePath === right.workspace.mainFilePath &&
    left.filePath === right.filePath &&
    left.start === right.start &&
    left.end === right.end &&
    left.expectedRevision === right.expectedRevision &&
    left.expectedSource === right.expectedSource
  )
}

function createTrackedDocumentPasteTarget({
  state,
  getState,
  repository,
  range
}: {
  state: EditorState
  getState: () => EditorState
  repository: MonacoWorkspaceSourceRepository
  range: NonNullable<EditorState['selectedSourceRange']>
}): TrackedDocumentPasteTarget | null {
  const snapshot = repository.getSnapshot()
  const file = snapshot.files.get(range.filePath)
  if (
    snapshot.sourceRevision !== state.workspace.sourceRevision ||
    file?.text.getText() !== state.workspace.files[range.filePath]?.contents
  ) return null
  const model = repository.getModel(range.filePath)
  const workspaceId = snapshot.id
  const rootPath = state.workspace.rootPath
  const mainFilePath = state.workspace.mainFilePath
  let trackedRange = {
    start: range.start.offset,
    end: range.end.offset
  }
  let decorationId = createPasteTargetDecoration(model, trackedRange)
  let subscription: Disposable | null = null
  let disposed = false
  let invalid = false

  const invalidate = (): void => {
    if (invalid) return
    invalid = true
    if (!model.isDisposed()) {
      model.deltaDecorations([decorationId], [])
    }
  }

  subscription = repository.subscribe((change) => {
    if (disposed || invalid) return
    if (
      change.workspaceId !== workspaceId ||
      change.origin !== 'command' ||
      change.fileSetChanged
    ) {
      invalidate()
      return
    }
    const fileChange = change.files.find(
      ({ filePath }) => filePath === range.filePath
    )
    if (!fileChange) return
    const nextRange = transformTrackedPasteRange(
      trackedRange,
      fileChange.changes
    )
    if (
      !nextRange ||
      model.isDisposed() ||
      nextRange.end > model.getValueLength()
    ) {
      invalidate()
      return
    }
    trackedRange = nextRange
    decorationId = model.deltaDecorations(
      [decorationId],
      [createPasteTargetDecorationData(model, trackedRange)]
    )[0]
  })

  return {
    current() {
      if (disposed || invalid || model.isDisposed()) return null
      const currentState = getState()
      const currentSnapshot = repository.getSnapshot()
      const currentFile = currentSnapshot.files.get(range.filePath)
      const currentRange = model.getDecorationRange(decorationId)
      if (
        currentSnapshot.id !== workspaceId ||
        currentState.workspace.rootPath !== rootPath ||
        currentState.workspace.mainFilePath !== mainFilePath ||
        currentState.workspace.sourceRevision !== currentSnapshot.sourceRevision ||
        currentState.activeEditingSurface !== 'document' ||
        currentState.sourceLensPreview ||
        currentState.preamblePreview ||
        currentState.sourceComposition ||
        currentState.documentNodeDragPreview ||
        !currentFile ||
        !currentRange
      ) return null
      const expectedSource = currentFile.text.getText()
      if (
        currentState.workspace.files[range.filePath]?.contents !== expectedSource
      ) return null
      return {
        workspace: createWorkspaceProviderInput(currentState.workspace),
        filePath: range.filePath,
        start: model.getOffsetAt(currentRange.getStartPosition()),
        end: model.getOffsetAt(currentRange.getEndPosition()),
        expectedSource,
        expectedRevision: currentSnapshot.sourceRevision
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      subscription?.dispose()
      subscription = null
      if (!invalid && !model.isDisposed()) {
        model.deltaDecorations([decorationId], [])
      }
    }
  }
}

function createPasteTargetDecoration(
  model: monaco.editor.ITextModel,
  range: { start: number; end: number }
): string {
  return model.deltaDecorations(
    [],
    [createPasteTargetDecorationData(model, range)]
  )[0]
}

function createPasteTargetDecorationData(
  model: monaco.editor.ITextModel,
  range: { start: number; end: number }
): monaco.editor.IModelDeltaDecoration {
  return {
    range: monaco.Range.fromPositions(
      model.getPositionAt(range.start),
      model.getPositionAt(range.end)
    ),
    options: {
      stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
    }
  }
}

function transformTrackedPasteRange(
  range: { start: number; end: number },
  changes: readonly SourceTextChange[]
): { start: number; end: number } | null {
  let current = range
  let accumulatedDelta = 0
  for (const change of [...changes].sort(
    (left, right) => left.rangeOffset - right.rangeOffset
  )) {
    const start = change.rangeOffset + accumulatedDelta
    const end = start + change.rangeLength
    const next = transformTrackedPasteRangeThroughChange(current, {
      start,
      end,
      insertLength: change.text.length
    })
    if (!next) return null
    current = next
    accumulatedDelta += change.text.length - change.rangeLength
  }
  return current
}

function transformTrackedPasteRangeThroughChange(
  range: { start: number; end: number },
  change: { start: number; end: number; insertLength: number }
): { start: number; end: number } | null {
  const changeIsInsertion = change.start === change.end
  const targetIsCaret = range.start === range.end
  const delta = change.insertLength - (change.end - change.start)

  if (change.end < range.start) {
    return { start: range.start + delta, end: range.end + delta }
  }
  if (change.end === range.start) {
    if (changeIsInsertion && change.start === range.start) {
      return targetIsCaret ? range : null
    }
    return { start: range.start + delta, end: range.end + delta }
  }
  if (change.start > range.end) return range
  if (change.start === range.end) {
    if (changeIsInsertion && change.start < range.end) return null
    return range
  }

  if (
    change.start <= range.start &&
    change.end >= range.end
  ) {
    return { start: change.start, end: change.start }
  }
  return null
}

function captureLensMarkdownPasteTarget(
  state: EditorState,
  monacoSelection: ActiveMonacoCommandSelection,
  context: SourceLensLanguageContext | null
): MarkdownPasteTarget | null {
  if (!context || context.localText !== monacoSelection.value) return null
  const sourceSelection = context.toSourceSelection({
    start: monacoSelection.start,
    end: monacoSelection.end
  })
  return {
    surface: 'lens',
    workspace: workspaceWithSource(
      state.workspace,
      context.document.filePath,
      context.document.text
    ),
    filePath: context.document.filePath,
    start: sourceSelection.start,
    end: sourceSelection.end,
    localStart: monacoSelection.start,
    localEnd: monacoSelection.end,
    expectedValue: monacoSelection.value,
    expectedRevision: state.workspace.sourceRevision
  }
}

function workspaceWithSource(
  workspace: WorkspaceState,
  filePath: string,
  source: string
): WorkspaceState {
  const providerWorkspace = createWorkspaceProviderInput(workspace)
  return {
    ...providerWorkspace,
    files: {
      ...providerWorkspace.files,
      [filePath]: { path: filePath, contents: source }
    }
  }
}
