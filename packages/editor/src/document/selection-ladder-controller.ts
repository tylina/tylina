import type { Dispatch, SetStateAction } from 'react'
import type {
  DocumentSelectionLadderRange,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentSelectAll,
  applyDocumentSelectAllExpansion,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  pickNextSelectionLadderRange,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../source-lens/app-bridge'

export interface DocumentSelectionLadderController {
  expand(): Promise<void>
  shrink(): void
  selectAll(): Promise<void>
}

interface DocumentSelectAllRuntime {
  session: DocumentSelectAllSession | null
  cachedLadder: {
    workspace: WorkspaceState
    ranges: DocumentSelectionLadderRange[]
  } | null
}

interface DocumentSelectAllSession {
  key: string
  pendingIntents: number
  requestActive: boolean
  activePromise: Promise<void> | null
}

export function createDocumentSelectionLadderController({
  api,
  getState,
  setState
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  getState(): EditorState
  setState: Dispatch<SetStateAction<EditorState>>
}): DocumentSelectionLadderController {
  const selectAllRuntime: DocumentSelectAllRuntime = {
    session: null,
    cachedLadder: null
  }

  function requestSelectionLadder(
    requestApi: TylinaApi['documentIntelligence'] | undefined,
    state: EditorState,
    selectedRange: SourceRange
  ): Promise<DocumentSelectionLadderRange[]> | null {
    if (!requestApi) return null
    return requestApi.selectionLadderForSourceRange({
      workspace: state.workspace,
      filePath: selectedRange.filePath,
      startOffset: selectedRange.start.offset,
      endOffset: selectedRange.end.offset
    })
  }

  function selectAll(): Promise<void> {
    const state = getState()
    const selectedRange = state.selectedSourceRange
    if (!selectedRange) {
      selectAllRuntime.session = null
      setState((current) => applyDocumentSelectAll(current))
      return Promise.resolve()
    }
    if (isCompleteSourceRange(state, selectedRange)) {
      selectAllRuntime.session = null
      return Promise.resolve()
    }

    const sessionKey = createSelectAllSessionKey(state, selectedRange)
    const session = selectAllRuntime.session?.key === sessionKey
      ? selectAllRuntime.session
      : {
          key: sessionKey,
          pendingIntents: 0,
          requestActive: false,
          activePromise: null
        }
    selectAllRuntime.session = session
    session.pendingIntents += 1
    if (session.requestActive) return session.activePromise ?? Promise.resolve()

    const cachedLadder = selectAllRuntime.cachedLadder
    if (
      cachedLadder &&
      isSameWorkspaceSnapshot(state.workspace, cachedLadder.workspace) &&
      cachedLadder.ranges.some((range) => isSameSourceRange(range, selectedRange))
    ) {
      const intentCount = takePendingSelectAllIntents(session)
      setState((current) =>
        isSameSourceRange(current.selectedSourceRange, selectedRange)
          ? applySelectAllIntents(current, cachedLadder.ranges, intentCount)
          : current
      )
      return Promise.resolve()
    }

    const workspace = state.workspace
    const request = requestSelectionLadder(api, state, selectedRange)
    if (!request) {
      session.pendingIntents = 0
      setState((current) => applyDocumentSelectAllExpansion(current))
      return Promise.resolve()
    }

    session.requestActive = true
    const activePromise = request.then((ranges) => {
      if (selectAllRuntime.session !== session) return
      selectAllRuntime.cachedLadder = { workspace, ranges }
      const intentCount = takePendingSelectAllIntents(session)
      setState((current) => {
        if (
          !isSameWorkspaceSnapshot(current.workspace, workspace) ||
          !isSameSourceRange(current.selectedSourceRange, selectedRange)
        ) {
          return current
        }
        return applySelectAllIntents(current, ranges, intentCount)
      })
    }).catch(() => {
      if (selectAllRuntime.session !== session) return
      session.pendingIntents = 0
      setState((current) =>
        isSameWorkspaceSnapshot(current.workspace, workspace) &&
        isSameSourceRange(current.selectedSourceRange, selectedRange)
          ? applyDocumentSelectAllExpansion(current)
          : current
      )
    }).finally(() => {
      if (selectAllRuntime.session !== session) return
      session.requestActive = false
      session.activePromise = null
      if (session.pendingIntents > 0) {
        void selectAll()
      }
    })
    session.activePromise = activePromise
    return activePromise
  }

  return {
    expand() {
      const state = getState()
      const selectedRange = state.selectedSourceRange
      if (!selectedRange) return Promise.resolve()
      const workspace = state.workspace
      const request = requestSelectionLadder(api, state, selectedRange)
      if (!request) return Promise.resolve()

      return request.then((ranges) => {
        setState((current) => {
          if (
            !isSameWorkspaceSnapshot(current.workspace, workspace) ||
            !isSameSourceRange(current.selectedSourceRange, selectedRange)
          ) {
            return current
          }
          const nextRange = pickNextSelectionLadderRange(selectedRange, ranges)
          return nextRange ? applySelectionLadderExpansion(current, nextRange) : current
        })
      }).catch(() => undefined)
    },
    shrink() {
      setState((current) => applySelectionLadderShrink(current))
    },
    selectAll
  }
}

function takePendingSelectAllIntents(session: DocumentSelectAllSession): number {
  const intentCount = session.pendingIntents
  session.pendingIntents = 0
  return intentCount
}

function createSelectAllSessionKey(
  state: EditorState,
  range: SourceRange
): string {
  return [
    state.workspace.rootPath,
    state.workspace.mainFilePath,
    state.workspace.sourceRevision,
    state.workspace.renderGeneration,
    range.filePath,
    range.start.offset,
    range.end.offset
  ].join(':')
}

function applySelectAllIntents(
  state: EditorState,
  ranges: DocumentSelectionLadderRange[],
  intentCount: number
): EditorState {
  let next = state
  for (let intent = 0; intent < intentCount; intent += 1) {
    const currentRange = next.selectedSourceRange
    if (!currentRange) {
      return applyDocumentSelectAll(next)
    }
    if (isCompleteSourceRange(next, currentRange)) {
      return next
    }
    const currentIsStructure = ranges.some(
      (range) =>
        range.selectAllScope === 'structure' &&
        isSameSourceRange(range, currentRange)
    )
    const structureCandidates = ranges.filter(
      (range) => range.selectAllScope === 'structure'
    )
    const contentCandidates = ranges.filter(
      (range) => range.selectAllScope === 'content'
    )
    const candidates = next.selectionLadderStack.length > 0 || currentIsStructure
      ? structureCandidates
      : contentCandidates.length > 0
        ? contentCandidates
        : ranges
    const expandedRange = pickNextSelectionLadderRange(currentRange, candidates)
    next = expandedRange
      ? applySelectionLadderExpansion(next, expandedRange)
      : applyDocumentSelectAllExpansion(next)
  }
  return next
}

function isSameWorkspaceSnapshot(current: WorkspaceState, captured: WorkspaceState): boolean {
  return (
    current.rootPath === captured.rootPath &&
    current.mainFilePath === captured.mainFilePath &&
    current.renderGeneration === captured.renderGeneration &&
    current.sourceRevision === captured.sourceRevision
  )
}

function isCompleteSourceRange(state: EditorState, range: SourceRange): boolean {
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) return false
  const start = Math.min(range.start.offset, range.end.offset)
  const end = Math.max(range.start.offset, range.end.offset)
  return start === 0 && end === source.length
}
