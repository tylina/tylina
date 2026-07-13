import type { Dispatch, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  pickNextSelectionLadderRange,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../source-lens/app-bridge'

export interface DocumentSelectionLadderController {
  expand(): void
  shrink(): void
}

export function createDocumentSelectionLadderController({
  api,
  state,
  setState
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  state: EditorState
  setState: Dispatch<SetStateAction<EditorState>>
}): DocumentSelectionLadderController {
  return {
    expand() {
      const selectedRange = state.selectedSourceRange
      if (!api || !selectedRange) return
      const workspace = state.workspace

      void api.selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: selectedRange.start.offset,
        endOffset: selectedRange.end.offset
      }).then((ranges) => {
        setState((current) => {
          if (
            current.workspace.renderGeneration !== workspace.renderGeneration ||
            current.workspace.sourceRevision !== workspace.sourceRevision ||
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
    }
  }
}
