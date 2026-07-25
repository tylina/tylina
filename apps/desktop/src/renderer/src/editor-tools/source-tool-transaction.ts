import type { SourceEditPlan, WorkspaceState } from '@tylina/document-intelligence'

import type { SourceInsertionTarget } from '../editor/source-insertion-target'

export interface SourceToolInsertionSession {
  activeSurface: 'document' | 'source' | 'prefix'
  rootPath: string
  sourceRevision: number
  fileVersion: number
  target: SourceInsertionTarget
}

export interface SourceToolPlannedEdit {
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
  blankPreviewSource?: string
  selectionOffset: number
  before: string
}

export function createSourceToolPlannedEdit({
  workspace,
  session,
  plan
}: {
  workspace: WorkspaceState
  session: SourceToolInsertionSession
  plan: SourceEditPlan
}): SourceToolPlannedEdit {
  const source = workspace.files[session.target.filePath]?.contents
  if (
    source === undefined ||
    workspace.rootPath !== session.rootPath ||
    workspace.sourceRevision !== session.sourceRevision
  ) {
    throw new Error('stale')
  }
  const startOffset = plan.replaceStartOffset ?? session.target.startOffset
  const endOffset = plan.replaceEndOffset ?? session.target.endOffset
  const selectionOffset = plan.selectionOffset ?? plan.replacement.length
  if (
    !Number.isInteger(startOffset) ||
    !Number.isInteger(endOffset) ||
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > source.length ||
    !Number.isInteger(selectionOffset) ||
    selectionOffset < 0 ||
    selectionOffset > plan.replacement.length
  ) {
    throw new Error('provider returned an invalid visual tool source edit')
  }

  return {
    filePath: session.target.filePath,
    startOffset,
    endOffset,
    replacement: plan.replacement,
    ...(plan.blankPreviewSource === undefined
      ? {}
      : { blankPreviewSource: plan.blankPreviewSource }),
    selectionOffset,
    before: source.slice(startOffset, endOffset)
  }
}

export function createSourceToolPreviewWorkspace(
  workspace: WorkspaceState,
  edit: SourceToolPlannedEdit,
  blankDocument = false
): WorkspaceState {
  const file = workspace.files[edit.filePath]
  if (!file) throw new Error('visual tool target file is missing')
  return {
    ...workspace,
    files: {
      ...workspace.files,
      [edit.filePath]: {
        ...file,
        contents: blankDocument
          ? edit.blankPreviewSource ?? edit.replacement
          : file.contents.slice(0, edit.startOffset) +
            edit.replacement +
            file.contents.slice(edit.endOffset)
      }
    },
    sourceRevision: workspace.sourceRevision + 1
  }
}

export function isCurrentSourceToolInsertionSession({
  session,
  rootPath,
  sourceRevision,
  fileVersion
}: {
  session: SourceToolInsertionSession | null
  rootPath: string
  sourceRevision: number
  fileVersion: number | null
}): boolean {
  return Boolean(
    session &&
    session.rootPath === rootPath &&
    session.sourceRevision === sourceRevision &&
    session.fileVersion === fileVersion
  )
}
