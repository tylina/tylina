import { useEffect, type Dispatch, type SetStateAction } from 'react'
import type { EditorState } from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import type { SourceLensDraft } from './model'

/** A validation fallback may open before the real selection mapping arrives. */
export function usePendingSourceLensAnchor(
  state: EditorState,
  draft: SourceLensDraft | null,
  setDraft: Dispatch<SetStateAction<SourceLensDraft | null>>
): void {
  useEffect(() => {
    if (!draft || draft.anchorBoxes.length || !state.selectedRenderedSelectionBoxes.length ||
      state.workspace.sourceRevision !== draft.sourceRevision ||
      !isSameSourceRange(state.selectedSourceRange, draft.ownerRange ?? draft.range)) return
    setDraft((current) => current === draft
      ? { ...current, anchorBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({ ...box })) }
      : current)
  }, [draft, state.selectedSourceRange, state.selectedRenderedSelectionBoxes,
    state.workspace.sourceRevision, setDraft])
}
