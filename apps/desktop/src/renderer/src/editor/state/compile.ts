import {
  createRenderedHitForSnapshot,
  type PagePoint,
  type RenderedHit,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { EditorState } from '../types'

export function createEditorCompileWorkspace(state: EditorState): WorkspaceState {
  if (!state.sourceLensPreview && !state.documentComposition && !state.documentAnchor) {
    return state.workspace
  }

  const files = { ...state.workspace.files }
  if (state.sourceLensPreview) {
    files[state.sourceLensPreview.filePath] = {
      path: state.sourceLensPreview.filePath,
      contents: state.sourceLensPreview.draftSource
    }
  }
  if (state.documentComposition) {
    files[state.workspace.mainFilePath] = {
      path: state.workspace.mainFilePath,
      contents: state.documentComposition.draftSource
    }
  }
  if (state.documentAnchor) {
    files[state.workspace.mainFilePath] = {
      path: state.workspace.mainFilePath,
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
    state.workspace.sourceRevision,
    state.workspace.mainFilePath,
    state.sourceLensPreview?.sessionId ?? null,
    state.sourceLensPreview?.filePath ?? null,
    state.sourceLensPreview?.draftSource ?? null,
    state.documentComposition?.draftSource ?? null,
    state.documentAnchor?.anchorSource ?? null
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
