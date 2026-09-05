import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { SourceEditSurfaceResolver } from '../editor/source-edit-surface'
import {
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createDocumentTargetMoveIntent,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createSourceRangeForSelection,
  guardDocumentAnchorPageCount,
  type EditorState,
  type SourceSelection
} from '../editor/state'

type SidebarNavigationProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'renderedSelectionBoxesForSourceRange'
>

export function navigateFromWorkspaceSidebarTool({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  filePath,
  selection,
  preserveExactSelection = false,
  preserveDocumentPageCount = false,
  focusDocument = true,
  requestDocumentFocus,
  openSourceEditSurface,
  isCurrentRequest = () => true
}: {
  documentIntelligence: SidebarNavigationProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  filePath: string
  selection: SourceSelection
  preserveExactSelection?: boolean
  preserveDocumentPageCount?: boolean
  focusDocument?: boolean
  requestDocumentFocus: () => void
  openSourceEditSurface?: SourceEditSurfaceResolver
  isCurrentRequest?: () => boolean
}): void {
  const sourceState = editorStateRef.current
  const source = sourceState.workspace.files[filePath]?.contents
  if (source === undefined) return
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection
  })
  if (!range) return

  if (documentIntelligence && filePath === sourceState.workspace.mainFilePath) {
    if (!preserveDocumentPageCount) {
      setEditorState((currentState) => {
        const selectedState = applySelectedSourceRange(currentState, range)
        return {
          ...selectedState,
          mode: selectedState.mode === 'source' ? 'split' : selectedState.mode,
          activeEditingSurface: 'document'
        }
      })
      if (focusDocument) requestDocumentFocus()
    }

    const requestKey = createEditorCompileRequestKey(sourceState)
    const workspace = createEditorCompileWorkspace(sourceState)
    void documentIntelligence.documentTargetForSourceOffset({
      workspace,
      filePath,
      offset: range.start.offset,
      context: {
        selectedStartOffset: range.start.offset,
        selectedEndOffset: range.end.offset,
        originStartOffset: range.start.offset,
        originEndOffset: range.end.offset,
        direction: 'right',
        intent: 'select'
      }
    }).then(async (target) => {
      if (!isCurrentRequest()) return null
      const boxes = target?.kind === 'providerCoarse'
        ? await documentIntelligence.renderedSelectionBoxesForSourceRange({
            workspace,
            filePath: target.range.filePath,
            startOffset: target.range.start.offset,
            endOffset: target.range.end.offset
          }).catch(() => [])
        : []
      return isCurrentRequest() ? { target, boxes } : null
    }).then((resolved) => {
      if (!resolved || !isCurrentRequest()) return
      const { target, boxes } = resolved
      if (
        createEditorCompileRequestKey(editorStateRef.current) !== requestKey ||
        editorStateRef.current.workspace.mainFilePath !== filePath
      ) return
      if (
        preserveDocumentPageCount &&
        (
          !target ||
          target.kind === 'invisibleSource' ||
          (target.kind === 'providerCoarse' && boxes.length === 0)
        )
      ) return
      if (
        !preserveDocumentPageCount &&
        target &&
        (target.kind === 'invisibleSource' || target.kind === 'providerCoarse') &&
        openSourceEditSurface?.({ range: target.range })
      ) return
      setEditorState((currentState) => {
        if (
          !isCurrentRequest() ||
          createEditorCompileRequestKey(currentState) !== requestKey ||
          currentState.workspace.mainFilePath !== filePath
        ) {
          return currentState
        }
        if (!target || (
          (target.kind === 'invisibleSource' || target.kind === 'providerCoarse') &&
          boxes.length === 0
        )) {
          return {
            ...applySelectedSourceRange(currentState, target?.range ?? range),
            mode: 'split',
            activeEditingSurface: 'source'
          }
        }
        const targetBase = boxes.length > 0
          ? applySelectedRenderedSelectionBoxes(
              applySelectedSourceRange(currentState, range),
              boxes
            )
          : currentState
        const targetIntent = target
          ? createDocumentTargetMoveIntent({
              candidateRange: range,
              direction: 'right',
              target
            })
          : null
        const targetedState = targetIntent && (
          !preserveExactSelection || targetIntent.kind === 'placeholder-anchor'
        )
          ? applyDocumentTargetMoveIntent(targetBase, targetIntent) ?? currentState
          : applySelectedSourceRange(targetBase, range)
        const stableTargetedState = preserveDocumentPageCount &&
          targetIntent?.kind === 'placeholder-anchor'
          ? guardDocumentAnchorPageCount(
              targetedState,
              currentState.preview.svgPages.length,
              { pageCountMismatchFallbackRange: null }
            )
          : targetedState
        return {
          ...stableTargetedState,
          mode: stableTargetedState.mode === 'source'
            ? 'split'
            : stableTargetedState.mode,
          activeEditingSurface: 'document'
        }
      })
      if (
        preserveDocumentPageCount &&
        focusDocument &&
        isCurrentRequest()
      ) requestDocumentFocus()
    }).catch(() => undefined)
    return
  }

  setEditorState((currentState) => ({
    ...applySelectedSourceRange(currentState, range),
    mode: 'split',
    activeEditingSurface: 'source'
  }))
}
