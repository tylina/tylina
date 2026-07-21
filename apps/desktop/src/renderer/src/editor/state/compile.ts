import {
  createRenderedHitForSnapshot,
  type PagePoint,
  type RenderedHit,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { EditorState } from '../types'

export function createEditorCompileWorkspace(state: EditorState): WorkspaceState {
  if (
    !state.sourceLensPreview &&
    !state.sourceComposition &&
    !state.documentNodeDragPreview &&
    !state.documentComposition &&
    !state.documentAnchor
  ) {
    return state.workspace
  }

  const files = { ...state.workspace.files }
  if (state.sourceLensPreview) {
    files[state.sourceLensPreview.filePath] = {
      path: state.sourceLensPreview.filePath,
      contents: state.sourceLensPreview.draftSource
    }
  } else if (state.sourceComposition) {
    files[state.sourceComposition.filePath] = {
      path: state.sourceComposition.filePath,
      contents: state.sourceComposition.draftSource
    }
  } else if (state.documentNodeDragPreview) {
    files[state.documentNodeDragPreview.filePath] = {
      path: state.documentNodeDragPreview.filePath,
      contents: state.documentNodeDragPreview.draftSource
    }
  } else if (state.documentComposition) {
    files[state.documentComposition.filePath] = {
      path: state.documentComposition.filePath,
      contents: state.documentComposition.draftSource
    }
  } else if (state.documentAnchor) {
    const filePath = state.documentAnchor.selectedSourceRange.filePath
    files[filePath] = {
      path: filePath,
      contents: state.documentAnchor.anchorSource
    }
  }

  return {
    ...state.workspace,
    files,
    sourceRevision: state.workspace.sourceRevision + 1
  }
}

export function createEditorCompileRequestKey(state: EditorState): string {
  return JSON.stringify([
    'compile-input',
    state.workspace.rootPath,
    state.workspace.rootAccess ?? null,
    state.workspace.diskRevision ?? null,
    state.workspace.sourceRevision,
    state.workspace.mainFilePath,
    state.sourceLensPreview?.sessionId ?? null,
    state.sourceLensPreview?.filePath ?? null,
    state.sourceLensPreview?.draftRevision ?? null,
    state.sourceComposition?.filePath ?? null,
    state.sourceComposition?.startModelVersion ?? null,
    state.sourceComposition?.currentModelVersion ?? null,
    state.documentNodeDragPreview?.sessionId ?? null,
    state.documentNodeDragPreview?.filePath ?? null,
    state.documentNodeDragPreview?.draftRevision ?? null,
    state.documentComposition?.sessionId ?? null,
    state.documentComposition?.filePath ?? null,
    state.documentComposition?.draftRevision ?? null,
    state.documentAnchor?.selectedSourceRange.filePath ?? null,
    state.documentAnchor?.selectedSourceRange.start.offset ?? null,
    state.documentAnchor?.selectedSourceRange.end.offset ?? null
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
