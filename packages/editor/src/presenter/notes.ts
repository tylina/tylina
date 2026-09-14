import type { WorkspaceState } from '@tylina/document-intelligence'
import type { ExportApi } from '@tylina/editor-host/export'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { normalizeTinymistExportResponse } from '../export/tinymist-response'
import { createPdfpcNotesByPageIndex, parsePdfpcFileMetadata } from './pdfpc'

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

export function readPresenterNotesResponse(result: unknown): Map<number, string> {
  const response = normalizeTinymistExportResponse(result)
  if ('items' in response || !response.data) throw new Error('Tinymist returned no presenter notes data.')
  let values: unknown
  try {
    const bytes = Uint8Array.from(atob(response.data), (character) => character.charCodeAt(0))
    values = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch { throw new Error('Tinymist returned invalid presenter notes data.') }
  if (!Array.isArray(values)) throw new Error('Tinymist returned an invalid presenter notes query result.')
  if (values.length === 0) return new Map()
  if (values.length !== 1) throw new Error('The document contains more than one PDFPC notes record.')
  const element: unknown = values[0]
  const metadata = element && typeof element === 'object' && 'value' in element ? element.value : undefined
  return createPdfpcNotesByPageIndex(parsePdfpcFileMetadata(metadata))
}
