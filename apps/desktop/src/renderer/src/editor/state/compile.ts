import {
  createRenderedHitForSnapshot,
  type PagePoint,
  type RenderedHit,
  type WorkspaceState
} from '@tylina/document-intelligence'
import {
  isDocumentAnchorPreviewPatch,
  isDocumentCompositionPreviewPatch,
  isSourceLensPreviewPatch
} from '../pending-source-patch'
import type { EditorState } from '../types'

export const SOURCE_LENS_PREVIEW_DEBOUNCE_MS = 120

export function createEditorCompileWorkspace(state: EditorState): WorkspaceState {
  if (!state.pendingSourcePatch) {
    return state.workspace
  }

  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.pendingSourcePatch.filePath]: {
          path: state.pendingSourcePatch.filePath,
          contents: state.pendingSourcePatch.draftSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.workspace.mainFilePath]: {
          path: state.workspace.mainFilePath,
          contents: state.pendingSourcePatch.draftSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [state.workspace.mainFilePath]: {
          path: state.workspace.mainFilePath,
          contents: state.pendingSourcePatch.anchorSource
        }
      },
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }

  return {
    ...state.workspace,
    files: {
      ...state.workspace.files,
      [state.workspace.mainFilePath]: {
        path: state.workspace.mainFilePath,
        contents: state.source
      }
    },
    sourceRevision: state.workspace.sourceRevision + 1
  }
}

export function createEditorCompileDelayMs(state: EditorState): number {
  return isSourceLensPreviewPatch(state.pendingSourcePatch)
    ? SOURCE_LENS_PREVIEW_DEBOUNCE_MS
    : 0
}

export function createEditorCompileRequestKey(state: EditorState): string {
  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'source-lens-preview',
      state.workspace.sourceRevision,
      state.pendingSourcePatch.filePath,
      state.pendingSourcePatch.draftSource
    ])
  }

  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'document-composition-preview',
      state.workspace.sourceRevision,
      state.workspace.mainFilePath,
      state.pendingSourcePatch.draftSource
    ])
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return JSON.stringify([
      'document-anchor-preview',
      state.workspace.sourceRevision,
      state.workspace.mainFilePath,
      state.pendingSourcePatch.anchorSource
    ])
  }

  return JSON.stringify([
    state.pendingSourcePatch ? 'document-draft' : 'workspace',
    state.workspace.sourceRevision,
    state.workspace.mainFilePath,
    state.source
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
