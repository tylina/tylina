import type { TylinaApi } from '../../../shared/document-intelligence'
import { createWorkspaceProviderInput, type EditorState } from '../editor/state'
import {
  isDocumentCopySessionCurrent,
  type DocumentCopyChoice,
  type DocumentCopySession
} from './document-copy-model'
import { readClipboardSelection, type EditorClipboardSelection } from './surface'

export interface DocumentCopyController {
  cancel(): void
  noteExactCopy(selection: EditorClipboardSelection): void
  copyCurrentSelection(): boolean
  cutCurrentSelection(): boolean
  selectChoice(choice: DocumentCopyChoice): boolean
}

export function createDocumentCopyController({
  editorState,
  hasActiveSourceLens,
  documentIntelligence,
  copySession,
  onCopySessionChange,
  writeSystemClipboard,
  cutDocumentSelection
}: {
  editorState(): EditorState
  hasActiveSourceLens(): boolean
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  copySession(): DocumentCopySession | null
  onCopySessionChange(session: DocumentCopySession | null): void
  writeSystemClipboard(source: string, plainText: string): boolean
  cutDocumentSelection(): boolean
}): DocumentCopyController {
  let requestGeneration = 0

  const cancel = (): void => {
    requestGeneration += 1
    onCopySessionChange(null)
  }

  const noteExactCopy = (selection: EditorClipboardSelection): void => {
    cancel()
    if (selection.surface !== 'document' || !documentIntelligence) return
    const state = editorState()
    const range = state.selectedSourceRange
    if (
      !range ||
      state.activeEditingSurface !== 'document' ||
      hasActiveSourceLens()
    ) {
      return
    }
    const requestId = requestGeneration
    const sourceRevision = state.workspace.sourceRevision
    const exactSource = selection.text
    const exactPlainText = selection.plainText ?? exactSource
    const filePath = range.filePath
    const start = range.start.offset
    const end = range.end.offset

    void documentIntelligence.standaloneCopyCandidateForSourceRange({
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath,
      startOffset: start,
      endOffset: end
    }).then((candidate) => {
      if (requestId !== requestGeneration || !candidate) return
      const current = editorState()
      const currentRange = current.selectedSourceRange
      const candidateFile = current.workspace.files[candidate.filePath]
      if (
        hasActiveSourceLens() ||
        current.activeEditingSurface !== 'document' ||
        current.workspace.sourceRevision !== sourceRevision ||
        !currentRange ||
        currentRange.filePath !== filePath ||
        currentRange.start.offset !== start ||
        currentRange.end.offset !== end ||
        current.workspace.files[filePath]?.contents.slice(start, end) !== exactSource ||
        candidate.filePath !== filePath ||
        !candidateFile ||
        candidate.start.offset > start ||
        candidate.end.offset < end ||
        (candidate.start.offset === start && candidate.end.offset === end)
      ) {
        return
      }
      const completeSource = candidateFile.contents.slice(
        candidate.start.offset,
        candidate.end.offset
      )
      if (!completeSource || completeSource === exactSource) return
      onCopySessionChange({
        filePath,
        start,
        end,
        sourceRevision,
        activeChoice: 'exact',
        exact: { source: exactSource, plainText: exactPlainText },
        complete: {
          source: completeSource,
          plainText: candidate.clipboardText ?? completeSource
        }
      })
    }).catch((error) => {
      if (requestId === requestGeneration) {
        console.error('Standalone copy candidate planning failed', error)
      }
    })
  }

  const currentDocumentSelection = (): EditorClipboardSelection | null =>
    readClipboardSelection({ surface: 'document', state: editorState() })

  const copyCurrentSelection = (): boolean => {
    const selection = currentDocumentSelection()
    if (!selection) return false
    const copied = writeSystemClipboard(
      selection.text,
      selection.plainText ?? selection.text
    )
    if (copied) noteExactCopy(selection)
    return copied
  }

  const cutCurrentSelection = (): boolean => {
    const selection = currentDocumentSelection()
    if (!selection) return false
    cancel()
    if (!writeSystemClipboard(selection.text, selection.plainText ?? selection.text)) {
      return false
    }
    return cutDocumentSelection()
  }

  const selectChoice = (choice: DocumentCopyChoice): boolean => {
    const session = copySession()
    if (
      !session ||
      !isDocumentCopySessionCurrent({
        session,
        state: editorState(),
        hasSourceLens: hasActiveSourceLens()
      })
    ) {
      cancel()
      return false
    }
    const representation = session[choice]
    if (!writeSystemClipboard(representation.source, representation.plainText)) {
      return false
    }
    onCopySessionChange({ ...session, activeChoice: choice })
    return true
  }

  return {
    cancel,
    noteExactCopy,
    copyCurrentSelection,
    cutCurrentSelection,
    selectChoice
  }
}
