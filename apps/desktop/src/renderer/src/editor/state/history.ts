import {
  redoHistoryTransaction,
  undoHistoryTransaction,
  type HistoryTransaction,
  type SourceRange
} from '@tylina/document-intelligence'
import {
  commonPrefixOffset,
  createCollapsedSourceRange
} from '../source-text'
import { createSourceSelectionForRange } from '../source-pane'
import type { EditorState } from '../types'
import { applyEditorSourceResult } from './source-result'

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
