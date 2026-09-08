import type { SourceRange, WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'

import type { WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import type { DocumentFileNavigationPolicy } from '@tylina/editor-host/workspace-persistence'
import {
  createWorkspacePathChild,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type {
  DocumentCompositionPreviewPatch,
  DocumentAnchorPreviewPatch,
  DocumentInvisibleSourceTarget,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionReturnTarget,
  EditorState,
  SourceLensPreviewPatch
} from '../editor/types'

export function remapEditorWorkspacePaths(
  state: EditorState,
  pathMove: WorkspacePathMove
): EditorState {
  return {
    ...state,
    activeSourceFilePath: remapWorkspacePath(state.activeSourceFilePath, pathMove),
    documentFileNavigationPolicy: remapDocumentFileNavigationPolicy(
      state.documentFileNavigationPolicy,
      pathMove
    ),
    workspace: remapWorkspaceStatePaths(state.workspace, pathMove),
    selectedSourceRange: remapSourceRange(state.selectedSourceRange, pathMove),
    selectionLadderStack: state.selectionLadderStack.map((range) => remapSourceRangeValue(range, pathMove)),
    documentStructureSelectionReturnTarget: remapStructureSelectionReturnTarget(
      state.documentStructureSelectionReturnTarget,
      pathMove
    ),
    documentInvisibleSourceTarget: remapInvisibleSourceTarget(
      state.documentInvisibleSourceTarget,
      pathMove
    ),
    documentProviderCoarseTarget: remapProviderCoarseTarget(
      state.documentProviderCoarseTarget,
      pathMove
    ),
    sourceLensPreview: remapSourceLensPreviewPatch(state.sourceLensPreview, pathMove),
    preamblePreview: null,
    documentNodeDragPreview: null,
    documentComposition: remapDocumentCompositionPreviewPatch(
      state.documentComposition,
      pathMove
    ),
    documentInlineMarkupProjection: null,
    documentAnchor: remapDocumentAnchorPreviewPatch(state.documentAnchor, pathMove)
  }
}

export function remapPersistedWorkspaceRecordPaths<T extends {
  rootPath: string
  mainFilePath: string | null
  activeSourceFilePath: string | null
  documentFileNavigationPolicy?: DocumentFileNavigationPolicy
  folders?: string[]
  filePaths?: string[]
  entryModes?: Record<string, number>
  files: Record<string, { path: string; contents: string }>
  resources: Record<string, WorkspaceResource>
}>(record: T, pathMove: WorkspacePathMove): T {
  return {
    ...record,
    rootPath: remapWorkspacePath(record.rootPath, pathMove),
    mainFilePath: remapNullableWorkspacePath(record.mainFilePath, pathMove),
    activeSourceFilePath: remapNullableWorkspacePath(record.activeSourceFilePath, pathMove),
    documentFileNavigationPolicy: record.documentFileNavigationPolicy
      ? remapDocumentFileNavigationPolicy(record.documentFileNavigationPolicy, pathMove)
      : undefined,
    entryModes: record.entryModes && Object.fromEntries(Object.entries(record.entryModes).map(([path, mode]) => [remapWorkspacePath(path, pathMove), mode])),
    folders: record.folders?.map((path) => remapWorkspacePath(path, pathMove)),
    filePaths: record.filePaths?.map((path) => remapWorkspacePath(path, pathMove)),
    files: remapWorkspaceFiles(record.files, pathMove),
    resources: remapWorkspaceResources(record.resources, pathMove)
  }
}

function remapDocumentFileNavigationPolicy(
  policy: DocumentFileNavigationPolicy,
  pathMove: WorkspacePathMove
): DocumentFileNavigationPolicy {
  return {
    focusFilePath: remapNullableWorkspacePath(policy.focusFilePath, pathMove),
    visibilityOverrides: Object.fromEntries(
      Object.entries(policy.visibilityOverrides).map(([path, visibility]) => [
        remapWorkspacePath(path, pathMove),
        visibility
      ])
    )
  }
}

export function remapWorkspacePath(path: string, pathMove: WorkspacePathMove): string {
  const relativePath = createWorkspacePathRelative({
    rootPath: pathMove.fromPath,
    path
  })
  return relativePath === null
    ? path
    : relativePath
      ? createWorkspacePathChild({ rootPath: pathMove.toPath, relativePath })
      : pathMove.toPath
}

function remapWorkspaceStatePaths(
  workspace: WorkspaceState,
  pathMove: WorkspacePathMove
): WorkspaceState {
  return {
    ...workspace,
    rootPath: remapWorkspacePath(workspace.rootPath, pathMove),
    mainFilePath: remapWorkspacePath(workspace.mainFilePath, pathMove),
    entryModes: workspace.entryModes && Object.fromEntries(Object.entries(workspace.entryModes).map(([path, mode]) => [remapWorkspacePath(path, pathMove), mode])),
    folders: workspace.folders?.map((path) => remapWorkspacePath(path, pathMove)),
    filePaths: workspace.filePaths?.map((path) => remapWorkspacePath(path, pathMove)),
    files: remapWorkspaceFiles(workspace.files, pathMove),
    resources: remapWorkspaceResources(workspace.resources, pathMove),
    sourceRevision: workspace.sourceRevision + 1
  }
}

function remapWorkspaceFiles<T extends { path: string; contents: string }>(
  files: Record<string, T>,
  pathMove: WorkspacePathMove
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(files).map(([path, file]) => {
      const nextPath = remapWorkspacePath(path, pathMove)
      return [nextPath, { ...file, path: remapWorkspacePath(file.path, pathMove) }]
    })
  )
}

function remapWorkspaceResources(
  resources: Record<string, WorkspaceResource>,
  pathMove: WorkspacePathMove
): Record<string, WorkspaceResource> {
  return Object.fromEntries(
    Object.entries(resources).map(([path, resource]) => {
      const nextPath = remapWorkspacePath(path, pathMove)
      return [nextPath, { ...resource, path: remapWorkspacePath(resource.path, pathMove) }]
    })
  )
}

function remapStructureSelectionReturnTarget(
  target: DocumentStructureSelectionReturnTarget | null,
  pathMove: WorkspacePathMove
): DocumentStructureSelectionReturnTarget | null {
  return target ? { ...target, originRange: remapSourceRangeValue(target.originRange, pathMove) } : null
}

function remapInvisibleSourceTarget(
  target: DocumentInvisibleSourceTarget | null,
  pathMove: WorkspacePathMove
): DocumentInvisibleSourceTarget | null {
  return target
    ? {
        ...target,
        range: remapSourceRangeValue(target.range, pathMove),
        returnRange: remapSourceRangeValue(target.returnRange, pathMove)
      }
    : null
}

function remapProviderCoarseTarget(
  target: DocumentProviderCoarseTarget | null,
  pathMove: WorkspacePathMove
): DocumentProviderCoarseTarget | null {
  return target
    ? {
        ...target,
        range: remapSourceRangeValue(target.range, pathMove),
        returnRange: remapSourceRangeValue(target.returnRange, pathMove)
      }
    : null
}

function remapDocumentAnchorPreviewPatch(
  patch: DocumentAnchorPreviewPatch | null,
  pathMove: WorkspacePathMove
): DocumentAnchorPreviewPatch | null {
  return patch
    ? {
        ...patch,
        selectedSourceRange: remapSourceRangeValue(patch.selectedSourceRange, pathMove)
      }
    : null
}

function remapSourceLensPreviewPatch(
  patch: SourceLensPreviewPatch | null,
  pathMove: WorkspacePathMove
): SourceLensPreviewPatch | null {
  return patch
    ? {
        ...patch,
        filePath: remapWorkspacePath(patch.filePath, pathMove),
        sourceRange: remapSourceRangeValue(patch.sourceRange, pathMove),
        editRange: remapSourceRangeValue(patch.editRange, pathMove),
        selectedSourceRange: remapSourceRange(patch.selectedSourceRange, pathMove)
      }
    : null
}

function remapDocumentCompositionPreviewPatch(
  patch: DocumentCompositionPreviewPatch | null,
  pathMove: WorkspacePathMove
): DocumentCompositionPreviewPatch | null {
  return patch
    ? {
        ...patch,
        filePath: remapWorkspacePath(patch.filePath, pathMove),
        sourceRange: remapSourceRangeValue(patch.sourceRange, pathMove),
        selectedSourceRange: remapSourceRange(patch.selectedSourceRange, pathMove),
        originalDocumentAnchor: remapDocumentAnchorPreviewPatch(
          patch.originalDocumentAnchor,
          pathMove
        ),
        originalDocumentInlineMarkupProjection: null
      }
    : null
}

function remapSourceRange(
  range: SourceRange | null,
  pathMove: WorkspacePathMove
): SourceRange | null {
  return range ? remapSourceRangeValue(range, pathMove) : null
}

function remapSourceRangeValue(range: SourceRange, pathMove: WorkspacePathMove): SourceRange {
  return {
    filePath: remapWorkspacePath(range.filePath, pathMove),
    start: { ...range.start, path: remapWorkspacePath(range.start.path, pathMove) },
    end: { ...range.end, path: remapWorkspacePath(range.end.path, pathMove) }
  }
}

function remapNullableWorkspacePath(
  path: string | null,
  pathMove: WorkspacePathMove
): string | null {
  return path ? remapWorkspacePath(path, pathMove) : null
}
