import type { SourceRange, WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'

import type { WorkspacePathMove } from '../../../shared/workspace-persistence'
import type {
  DocumentCompositionPreviewPatch,
  DocumentInvisibleSourceTarget,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionReturnTarget,
  EditorState,
  PendingSourcePatch,
  SourceLensPreviewPatch
} from '../editor/types'

export function remapEditorWorkspacePaths(
  state: EditorState,
  pathMove: WorkspacePathMove
): EditorState {
  return {
    ...state,
    activeSourceFilePath: remapWorkspacePath(state.activeSourceFilePath, pathMove),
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
    pendingSourcePatch: remapPendingSourcePatch(state.pendingSourcePatch, pathMove),
    history: {
      undoStack: state.history.undoStack.map((transaction) => ({
        ...transaction,
        patch: {
          ...transaction.patch,
          path: remapWorkspacePath(transaction.patch.path, pathMove)
        },
        viewState: transaction.viewState
          ? {
              ...transaction.viewState,
              ...(transaction.viewState.selectedSourceRange === undefined
                ? {}
                : {
                    selectedSourceRange: remapSourceRange(
                      transaction.viewState.selectedSourceRange,
                      pathMove
                    )
                  })
            }
          : undefined
      })),
      redoStack: state.history.redoStack.map((transaction) => ({
        ...transaction,
        patch: {
          ...transaction.patch,
          path: remapWorkspacePath(transaction.patch.path, pathMove)
        },
        viewState: transaction.viewState
          ? {
              ...transaction.viewState,
              ...(transaction.viewState.selectedSourceRange === undefined
                ? {}
                : {
                    selectedSourceRange: remapSourceRange(
                      transaction.viewState.selectedSourceRange,
                      pathMove
                    )
                  })
            }
          : undefined
      }))
    }
  }
}

export function remapPersistedWorkspaceRecordPaths<T extends {
  rootPath: string
  mainFilePath: string | null
  activeSourceFilePath: string | null
  files: Record<string, { path: string; contents: string }>
  resources: Record<string, WorkspaceResource>
}>(record: T, pathMove: WorkspacePathMove): T {
  return {
    ...record,
    rootPath: remapWorkspacePath(record.rootPath, pathMove),
    mainFilePath: remapNullableWorkspacePath(record.mainFilePath, pathMove),
    activeSourceFilePath: remapNullableWorkspacePath(record.activeSourceFilePath, pathMove),
    files: remapWorkspaceFiles(record.files, pathMove),
    resources: remapWorkspaceResources(record.resources, pathMove)
  }
}

export function remapWorkspacePath(path: string, pathMove: WorkspacePathMove): string {
  const fromPath = trimTrailingPathSeparator(pathMove.fromPath)
  const toPath = trimTrailingPathSeparator(pathMove.toPath)
  if (path === fromPath) {
    return toPath
  }

  if (path.startsWith(`${fromPath}/`) || path.startsWith(`${fromPath}\\`)) {
    return `${toPath}${path.slice(fromPath.length)}`
  }

  return path
}

function remapWorkspaceStatePaths(
  workspace: WorkspaceState,
  pathMove: WorkspacePathMove
): WorkspaceState {
  return {
    ...workspace,
    rootPath: remapWorkspacePath(workspace.rootPath, pathMove),
    mainFilePath: remapWorkspacePath(workspace.mainFilePath, pathMove),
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

function remapPendingSourcePatch(
  patch: PendingSourcePatch | null,
  pathMove: WorkspacePathMove
): PendingSourcePatch | null {
  if (!patch) {
    return null
  }

  if (patch.kind === 'source-lens-preview') {
    return remapSourceLensPreviewPatch(patch, pathMove)
  }

  if (patch.kind === 'document-composition-preview') {
    return remapDocumentCompositionPreviewPatch(patch, pathMove)
  }

  if (patch.kind === 'document-anchor-preview') {
    return {
      ...patch,
      selectedSourceRange: remapSourceRangeValue(patch.selectedSourceRange, pathMove)
    }
  }

  return {
    ...patch,
    selectedSourceRange: remapSourceRange(patch.selectedSourceRange, pathMove)
  }
}

function remapSourceLensPreviewPatch(
  patch: SourceLensPreviewPatch,
  pathMove: WorkspacePathMove
): SourceLensPreviewPatch {
  return {
    ...patch,
    filePath: remapWorkspacePath(patch.filePath, pathMove),
    sourceRange: remapSourceRangeValue(patch.sourceRange, pathMove),
    selectedSourceRange: remapSourceRange(patch.selectedSourceRange, pathMove)
  }
}

function remapDocumentCompositionPreviewPatch(
  patch: DocumentCompositionPreviewPatch,
  pathMove: WorkspacePathMove
): DocumentCompositionPreviewPatch {
  return {
    ...patch,
    sourceRange: remapSourceRangeValue(patch.sourceRange, pathMove),
    selectedSourceRange: remapSourceRange(patch.selectedSourceRange, pathMove)
  }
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

function trimTrailingPathSeparator(path: string): string {
  return path.length > 1 ? path.replace(/[\\/]+$/u, '') : path
}
