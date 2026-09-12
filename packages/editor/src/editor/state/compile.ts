import {
  compilerFeaturesKey,
  createRenderedHitForSnapshot,
  type PagePoint,
  type RenderedHit,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { EditorState } from '../types'

const memoryResourceOverlaysByIndex =
  new WeakMap<WorkspaceState['resources'], WorkspaceState['resources']>()
const providerWorkspaceByCanonical = new WeakMap<WorkspaceState, WorkspaceState>()

export type EditorCompileInputVariant =
  | 'canonical'
  | 'source-lens'
  | 'preamble'
  | 'source-composition'
  | 'node-drag'
  | 'document-composition'
  | 'inline-markup-source'
  | 'document-anchor'
  | 'external-edit-transition'

export function createEditorCompileWorkspace(state: EditorState): WorkspaceState {
  const canonicalWorkspace = createWorkspaceProviderInput(state.workspace)
  const variant = readEditorCompileInputVariant(state)
  if (variant === 'canonical') {
    return canonicalWorkspace
  }

  const files = { ...canonicalWorkspace.files }
  if (variant === 'external-edit-transition' && state.externalEditTransition) {
    for (const [filePath, contents] of Object.entries(
      state.externalEditTransition.draftFiles
    )) {
      files[filePath] = { path: filePath, contents }
    }
  } else if (variant === 'source-lens' && state.sourceLensPreview) {
    files[state.sourceLensPreview.filePath] = {
      path: state.sourceLensPreview.filePath,
      contents: state.sourceLensPreview.draftSource
    }
  } else if (variant === 'preamble' && state.preamblePreview) {
    files[state.preamblePreview.filePath] = {
      path: state.preamblePreview.filePath,
      contents: state.preamblePreview.draftSource
    }
  } else if (variant === 'source-composition' && state.sourceComposition) {
    files[state.sourceComposition.filePath] = {
      path: state.sourceComposition.filePath,
      contents: state.sourceComposition.draftSource
    }
  } else if (variant === 'node-drag' && state.documentNodeDragPreview) {
    files[state.documentNodeDragPreview.filePath] = {
      path: state.documentNodeDragPreview.filePath,
      contents: state.documentNodeDragPreview.draftSource
    }
  } else if (variant === 'document-composition' && state.documentComposition) {
    files[state.documentComposition.filePath] = {
      path: state.documentComposition.filePath,
      contents: state.documentComposition.draftSource
    }
  } else if (
    variant === 'inline-markup-source' &&
    state.documentInlineMarkupProjection
  ) {
    const projection = state.documentInlineMarkupProjection
    files[projection.filePath] = {
      path: projection.filePath,
      contents: projection.projectedSource
    }
  } else if (variant === 'document-anchor' && state.documentAnchor) {
    const filePath = state.documentAnchor.selectedSourceRange.filePath
    files[filePath] = {
      path: filePath,
      contents: state.documentAnchor.anchorSource
    }
  }

  return {
    ...canonicalWorkspace,
    files,
    sourceRevision: canonicalWorkspace.sourceRevision + 1
  }
}

export function readEditorCompileInputVariant(
  state: EditorState
): EditorCompileInputVariant {
  if (state.externalEditTransition) return 'external-edit-transition'
  if (state.preamblePreview) return 'preamble'
  if (state.sourceLensPreview) return 'source-lens'
  if (state.sourceComposition) return 'source-composition'
  if (state.documentNodeDragPreview) return 'node-drag'
  if (state.documentComposition) return 'document-composition'
  if (
    state.documentInlineMarkupProjection?.sourceRevision ===
    state.workspace.sourceRevision
  ) {
    return 'inline-markup-source'
  }
  if (state.documentAnchor) return 'document-anchor'
  return 'canonical'
}

export function createWorkspaceProviderInput(workspace: WorkspaceState): WorkspaceState {
  if (workspace.rootAccess !== 'filesystem') {
    return workspace
  }
  const cached = providerWorkspaceByCanonical.get(workspace)
  if (cached) return cached

  const providerWorkspace: WorkspaceState = {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    rootAccess: workspace.rootAccess,
    ...(workspace.experimentalFeatures ? { experimentalFeatures: workspace.experimentalFeatures } : {}),
    ...(workspace.diskRevision ? { diskRevision: workspace.diskRevision } : {}),
    files: workspace.files,
    resources: readMemoryResourceOverlays(workspace.resources),
    sourceRevision: workspace.sourceRevision,
    renderGeneration: workspace.renderGeneration
  }
  providerWorkspaceByCanonical.set(workspace, providerWorkspace)
  return providerWorkspace
}

function readMemoryResourceOverlays(
  resources: WorkspaceState['resources']
): WorkspaceState['resources'] {
  const cached = memoryResourceOverlaysByIndex.get(resources)
  if (cached) return cached
  const overlays = Object.fromEntries(
    Object.entries(resources).filter(
      ([, resource]) => resource.contentsBase64 !== undefined
    )
  )
  memoryResourceOverlaysByIndex.set(resources, overlays)
  return overlays
}

export function createEditorCompileRequestKey(state: EditorState): string {
  return JSON.stringify([
    'compile-input',
    compilerFeaturesKey(state.workspace.experimentalFeatures),
    state.workspace.rootPath,
    state.workspace.rootAccess ?? null,
    state.workspace.sourceRevision,
    state.workspace.mainFilePath,
    state.sourceLensPreview?.sessionId ?? null,
    state.sourceLensPreview?.filePath ?? null,
    state.sourceLensPreview?.draftRevision ?? null,
    state.preamblePreview?.sessionId ?? null,
    state.preamblePreview?.filePath ?? null,
    state.preamblePreview?.draftRevision ?? null,
    state.sourceComposition?.filePath ?? null,
    state.sourceComposition?.startModelVersion ?? null,
    state.sourceComposition?.currentModelVersion ?? null,
    state.documentNodeDragPreview?.sessionId ?? null,
    state.documentNodeDragPreview?.filePath ?? null,
    state.documentNodeDragPreview?.draftRevision ?? null,
    state.documentComposition?.sessionId ?? null,
    state.documentComposition?.filePath ?? null,
    state.documentComposition?.draftRevision ?? null,
    state.documentInlineMarkupProjection?.filePath ?? null,
    state.documentInlineMarkupProjection?.sourceRevision ?? null,
    state.documentInlineMarkupProjection?.markups.map((markup) => [
      markup.kind,
      markup.range.start.offset,
      markup.range.end.offset
    ]) ?? null,
    state.documentAnchor?.selectedSourceRange.filePath ?? null,
    state.documentAnchor?.selectedSourceRange.start.offset ?? null,
    state.documentAnchor?.selectedSourceRange.end.offset ?? null,
    state.externalEditTransition?.sessionId ?? null,
    state.externalEditTransition?.draftRevision ?? null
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
