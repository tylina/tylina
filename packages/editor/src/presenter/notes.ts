import type { WorkspaceState } from '@tylina/document-intelligence'
import type { ExportApi } from '@tylina/editor-host/export'
import { readPresenterNotesResponse } from '@tylina/editor-host/presenter-notes'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'

export { readPresenterNotesResponse } from '@tylina/editor-host/presenter-notes'

/** Absence is an empty Typst query result, never an exception inferred from an engine message. */
export async function loadPresenterNotes({ exportApi, languageServiceSession, workspace, signal }: {
  exportApi: ExportApi | undefined
  languageServiceSession: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  signal: AbortSignal
}): Promise<Map<number, string>> {
  signal.throwIfAborted()
  const exportWorkspace = exportApi ? await exportApi.resolveWorkspace({ workspace }) : workspace
  signal.throwIfAborted()
  const result = await languageServiceSession.exportDocument({
    workspace: exportWorkspace, signal, command: 'tinymist.exportQuery',
    // Query complete elements: filtering by `value` would silently discard an invalid labelled element.
    options: { format: 'json', outputExtension: 'pdfpc', selector: '<pdfpc-file>', one: false, pretty: false }
  })
  signal.throwIfAborted()
  return readPresenterNotesResponse(result)
}
