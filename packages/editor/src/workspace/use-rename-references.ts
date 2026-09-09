import { useRef, type MutableRefObject } from 'react'
import type { EditorState } from '../editor/state'
import type { PersistedWorkspaceRecord, WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { createSourceEditorDocument, createSourceEditorUri } from '../source-editor/model'
import { applyRenameReferencePlan } from './rename-reference-plan'

export type PrepareRenameReferences = (record: PersistedWorkspaceRecord, move: WorkspacePathMove) => Promise<PersistedWorkspaceRecord>

/** Share Source's existing LSP lifetime; file actions own admission and commit validation. */
export function useRenameReferences(editorState: MutableRefObject<EditorState>) {
  const session = useRef<SourceEditorLanguageServiceSession | null>(null)
  const prepare: PrepareRenameReferences = async (record, move) => {
    if (record.mainFilePath === null) return record
    const current = session.current
    if (!current) throw new Error('The language service is not ready for file rename')
    const workspace = editorState.current.workspace
    if (workspace.rootPath !== record.rootPath || workspace.mainFilePath !== record.mainFilePath) throw new Error('The workspace changed before rename')
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const receipt = await current.requestSyncedFileRename({ workspace, document, files: [{
      oldUri: createSourceEditorUri({ workspace, filePath: move.fromPath }),
      newUri: createSourceEditorUri({ workspace, filePath: move.toPath })
    }], signal: AbortSignal.timeout(15_000) })
    if (session.current !== current) throw new Error('The language service changed before rename')
    return applyRenameReferencePlan(record, workspace, receipt)
  }
  return { session, prepare }
}
