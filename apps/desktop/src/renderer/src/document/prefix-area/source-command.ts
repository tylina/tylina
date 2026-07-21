import type { SourceRange } from '@tylina/document-intelligence'

import {
  activatePrefixEditingSurface,
  applySelectedSourceRange,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type EditorState
} from '../../editor/state'
import { projectWorkspaceSourceSnapshot } from '../../editor/source-repository/editor-state-projection'
import type {
  MonacoTemporaryDocumentTextEditSession,
  MonacoWorkspaceSourceRepository
} from '../../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditSurfaceRequest } from '../../editor/source-edit-surface'

export interface DocumentPrefixTemporaryLineSession {
  repositorySession: MonacoTemporaryDocumentTextEditSession
  insertedText: string
}

export interface DocumentPrefixSourceEditResult {
  range: SourceRange
  source: string
  state: EditorState
  temporaryLineSession: DocumentPrefixTemporaryLineSession | null
}

export function insertEmptyDocumentPrefixLine({
  state,
  repository,
  prefix
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  prefix: SourceRange
}): DocumentPrefixSourceEditResult | null {
  if (
    prefix.filePath !== state.workspace.mainFilePath ||
    prefix.start.offset !== prefix.end.offset ||
    state.workspace.files[prefix.filePath]?.contents.length === 0 ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) {
    return null
  }

  const insertedText = repository.getModel(prefix.filePath).getEOL()

  const applied = applyDocumentPrefixSourceEdit({
    state,
    repository,
    prefix,
    request: {
      range: prefix,
      initialEdit: {
        replacement: insertedText,
        selection: { start: 0, end: 0 }
      }
    },
    operation: { kind: 'temporary' },
    temporary: true
  })
  if (!applied?.temporaryLineSession) return null
  return applied
}

export function applyInitialDocumentPrefixEdit({
  state,
  repository,
  prefix,
  request
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  prefix: SourceRange
  request: SourceEditSurfaceRequest
}): DocumentPrefixSourceEditResult | null {
  const initialEdit = request.initialEdit
  if (!initialEdit) return null
  return applyDocumentPrefixSourceEdit({
    state,
    repository,
    prefix,
    request,
    operation: { kind: 'typing', text: initialEdit.replacement },
    temporary: false
  })
}

export function removeUnmodifiedTemporaryDocumentPrefixLine({
  state,
  repository,
  session
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  session: DocumentPrefixTemporaryLineSession
}): DocumentPrefixSourceEditResult | null {
  const snapshot = repository.getSnapshot()
  const filePath = state.workspace.mainFilePath
  const file = snapshot.files.get(filePath)
  if (
    !file ||
    snapshot.revision !== state.workspace.sourceRevision ||
    file.text.getText().slice(0, session.insertedText.length) !== session.insertedText ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview ||
    repository.hasActiveComposition()
  ) {
    return null
  }

  const source = file.text.getText()
  const beforeSelection = createSourceSelectionForRange({
    source,
    mainFilePath: filePath,
    selectedSourceRange: state.selectedSourceRange
  }) ?? { start: 0, end: 0 }
  const result = repository.discardTemporaryDocumentTextEdit(
    session.repositorySession,
    {
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: file.version,
      edits: [{ start: 0, end: session.insertedText.length, insert: '' }],
      operation: { kind: 'temporary' },
      beforeSelection: {
        anchor: beforeSelection.start,
        head: beforeSelection.end
      },
      afterSelection: { anchor: 0, head: 0 }
    }
  )
  if (result.status !== 'applied') return null

  const nextSource = result.snapshot.files.get(filePath)?.text.getText()
  if (nextSource === undefined) return null
  const nextRange = createSourceRangeForSelection({
    source: nextSource,
    mainFilePath: filePath,
    selection: { start: 0, end: 0 }
  })
  if (!nextRange) return null

  return {
    range: nextRange,
    source: nextSource,
    state: projectWorkspaceSourceSnapshot(state, result.snapshot),
    temporaryLineSession: null
  }
}

function applyDocumentPrefixSourceEdit({
  state,
  repository,
  prefix,
  request,
  operation,
  temporary
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  prefix: SourceRange
  request: SourceEditSurfaceRequest
  operation:
    | { kind: 'standalone' }
    | { kind: 'temporary' }
    | { kind: 'typing'; text: string }
  temporary: boolean
}): DocumentPrefixSourceEditResult | null {
  const initialEdit = request.initialEdit
  if (
    !initialEdit ||
    request.range.filePath !== prefix.filePath ||
    request.range.start.offset < prefix.start.offset ||
    request.range.end.offset > prefix.end.offset ||
    request.range.start.offset > request.range.end.offset ||
    initialEdit.selection.start < 0 ||
    initialEdit.selection.end < initialEdit.selection.start ||
    initialEdit.selection.end > initialEdit.replacement.length ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview ||
    repository.hasActiveComposition()
  ) {
    return null
  }

  const snapshot = repository.getSnapshot()
  const file = snapshot.files.get(prefix.filePath)
  if (!file || snapshot.revision !== state.workspace.sourceRevision) {
    return null
  }

  const source = file.text.getText()
  const beforeSelection = createSourceSelectionForRange({
    source,
    mainFilePath: prefix.filePath,
    selectedSourceRange: state.selectedSourceRange
  }) ?? { start: 0, end: 0 }
  const editStart = request.range.start.offset
  const editEnd = request.range.end.offset
  const command = {
    workspaceId: snapshot.id,
    workspaceRevision: snapshot.revision,
    filePath: prefix.filePath,
    fileVersion: file.version,
    edits: [{ start: editStart, end: editEnd, insert: initialEdit.replacement }],
    operation,
    beforeSelection: {
      anchor: beforeSelection.start,
      head: beforeSelection.end
    },
    afterSelection: {
      anchor: editStart + initialEdit.selection.start,
      head: editStart + initialEdit.selection.end
    }
  }
  const temporaryResult = temporary
    ? repository.applyTemporaryDocumentTextEdit(command)
    : null
  const result = temporaryResult?.result ?? repository.applyDocumentTextEdit(command)
  if (result.status !== 'applied') {
    return null
  }

  const nextSource = result.snapshot.files.get(prefix.filePath)?.text.getText()
  if (nextSource === undefined) {
    return null
  }
  const nextPrefixEnd =
    prefix.end.offset - (editEnd - editStart) + initialEdit.replacement.length
  const nextPrefix = createSourceRangeForSelection({
    source: nextSource,
    mainFilePath: prefix.filePath,
    selection: { start: prefix.start.offset, end: nextPrefixEnd }
  })
  const caret = createSourceRangeForSelection({
    source: nextSource,
    mainFilePath: prefix.filePath,
    selection: {
      start: editStart + initialEdit.selection.start,
      end: editStart + initialEdit.selection.end
    }
  })
  if (!nextPrefix || !caret) {
    return null
  }

  const projectedState = projectWorkspaceSourceSnapshot(state, result.snapshot)
  return {
    range: nextPrefix,
    source: nextSource,
    state: activatePrefixEditingSurface(applySelectedSourceRange(projectedState, caret)),
    temporaryLineSession: temporaryResult?.session
      ? {
          repositorySession: temporaryResult.session,
          insertedText: initialEdit.replacement
        }
      : null
  }
}
