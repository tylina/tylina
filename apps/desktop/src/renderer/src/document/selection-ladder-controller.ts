import type { Dispatch, SetStateAction } from 'react'
import type {
  DocumentSelectionLadderRange,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentSelectAll,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  pickNextSelectionLadderRange,
  type EditorState
} from '../editor/state'
import { registerDocumentSelectionClipboardProjection } from '../editor/selection-clipboard-projection'
import { isSameSourceRange } from '../source-lens/app-bridge'

export interface DocumentSelectionLadderController {
  expand(): void
  shrink(): void
  selectAll(): void
}

interface DocumentSelectAllRuntime {
  api: TylinaApi['documentIntelligence'] | undefined
  getState(): EditorState
  setState: Dispatch<SetStateAction<EditorState>>
  pendingIntents: number
  requestActive: boolean
}

const documentSelectAllRuntimes =
  new WeakMap<Dispatch<SetStateAction<EditorState>>, DocumentSelectAllRuntime>()

export function createDocumentSelectionLadderController({
  api,
  getState,
  setState
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  getState(): EditorState
  setState: Dispatch<SetStateAction<EditorState>>
}): DocumentSelectionLadderController {
  const existingRuntime = documentSelectAllRuntimes.get(setState)
  const selectAllRuntime = existingRuntime ?? {
    api,
    getState,
    setState,
    pendingIntents: 0,
    requestActive: false
  }
  selectAllRuntime.api = api
  selectAllRuntime.getState = getState
  selectAllRuntime.setState = setState
  if (!existingRuntime) {
    documentSelectAllRuntimes.set(setState, selectAllRuntime)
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

  function selectAll(): void {
    selectAllRuntime.pendingIntents += 1
    if (selectAllRuntime.requestActive) return

    const state = selectAllRuntime.getState()
    const selectedRange = state.selectedSourceRange
    if (
      !selectedRange ||
      state.selectionLadderStack.length > 0 ||
      isCompleteSourceRange(state, selectedRange)
    ) {
      selectAllRuntime.pendingIntents = 0
      selectAllRuntime.setState((current) => applyDocumentSelectAll(current))
      return
    }

    const workspace = state.workspace
    const request = requestSelectionLadder(selectAllRuntime.api, state, selectedRange)
    if (!request) {
      selectAllRuntime.pendingIntents = 0
      selectAllRuntime.setState((current) => applyDocumentSelectAll(current))
      return
    }

    selectAllRuntime.requestActive = true
    void request.then((ranges) => {
      registerClipboardProjections(workspace, ranges)
      const intentCount = selectAllRuntime.pendingIntents
      selectAllRuntime.pendingIntents = 0
      selectAllRuntime.setState((current) => {
        if (
          !isSameWorkspaceSnapshot(current.workspace, workspace) ||
          !isSameSourceRange(current.selectedSourceRange, selectedRange)
        ) {
          return current
        }
        const localRange = pickNextSelectionLadderRange(selectedRange, ranges)
        const localState = localRange
          ? applySelectionLadderExpansion(current, localRange)
          : applyDocumentSelectAll(current)
        return intentCount > 1 ? applyDocumentSelectAll(localState) : localState
      })
    }).catch(() => {
      selectAllRuntime.pendingIntents = 0
      selectAllRuntime.setState((current) =>
        isSameWorkspaceSnapshot(current.workspace, workspace) &&
        isSameSourceRange(current.selectedSourceRange, selectedRange)
          ? applyDocumentSelectAll(current)
          : current
      )
    }).finally(() => {
      selectAllRuntime.requestActive = false
      if (selectAllRuntime.pendingIntents > 0) {
        selectAll()
      }
    })
  }

  return {
    expand() {
      const state = getState()
      const selectedRange = state.selectedSourceRange
      if (!selectedRange) return
      const workspace = state.workspace
      const request = requestSelectionLadder(api, state, selectedRange)
      if (!request) return

      void request.then((ranges) => {
        registerClipboardProjections(workspace, ranges)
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

function registerClipboardProjections(
  workspace: WorkspaceState,
  ranges: DocumentSelectionLadderRange[]
): void {
  for (const range of ranges) {
    if (range.clipboardText === undefined) continue
    const source = workspace.files[range.filePath]?.contents
    if (source === undefined) continue
    const start = Math.min(range.start.offset, range.end.offset)
    const end = Math.max(range.start.offset, range.end.offset)
    registerDocumentSelectionClipboardProjection(
      range,
      source.slice(start, end),
      range.clipboardText
    )
  }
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
