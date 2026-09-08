import type { TylinaEditorContext } from '@tylina/editor-host/editor-context'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { EditorState } from '../editor/types'
import { createSourceSelectionForRange } from '../editor/source-pane'
import type { ActiveMonacoCommandSelection } from '../source-editor/monaco/active-editor-command'
import type { SourceLensDraft } from '../source-lens/model'
import type { WorkspaceSourceSnapshot } from '../editor/source-repository/types'

/** Capture known source/model state synchronously; never query preview DOM or trigger compilation. */
export async function readTylinaEditorContext(state: EditorState, monaco: ActiveMonacoCommandSelection | null,
  lens: SourceLensDraft | null, hash: (source: string) => Promise<string> = hashSource,
  canonical?: WorkspaceSourceSnapshot): Promise<TylinaEditorContext> {
  if (canonical?.mainFilePath === null) {
    const result: TylinaEditorContext = { mainFile: null, activeFile: null, mode: state.mode,
      surface: 'document', revision: canonical.revision, selectionStatus: 'none', selection: null }
    if (state.mode === 'document' || monaco?.surface !== 'source' || !monaco.filePath) return result
    const source = canonical.files.get(monaco.filePath)?.text.getText()
    const file = createWorkspacePathRelative({ rootPath: canonical.rootPath, path: monaco.filePath })
    if (!file || source === undefined) return result
    result.activeFile = file; result.surface = 'source'; result.selectionStatus = 'unavailable'
    const { start, end } = monaco
    if (source !== monaco.value || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end < start || end > source.length) return result
    result.selectionStatus = 'available'
    result.selection = { file, kind: 'source', start, end, text: source.slice(start, Math.min(end, start + 32768)),
      truncated: end - start > 32768, sourceSha256: await hash(source) }
    return result
  }
  const { workspace } = state
  if (canonical && canonical.rootPath !== workspace.rootPath) throw new Error('The editor workspace is changing; query its state again')
  const text = (path: string) => canonical ? canonical.files.get(path)?.text.getText() : workspace.files[path]?.contents
  const relative = (path: string) => createWorkspacePathRelative({ rootPath: workspace.rootPath, path })
  const result: TylinaEditorContext = {
    mainFile: relative(workspace.mainFilePath), activeFile: relative(state.activeSourceFilePath),
    mode: state.mode, surface: state.activeEditingSurface, revision: canonical?.revision ?? workspace.sourceRevision,
    selectionStatus: 'none', selection: null
  }
  let source: string | undefined, filePath: string | null = null
  let range: { start: number; end: number } | null = null
  let kind: 'source' | 'draft' = 'source'
  if (lens) {
    result.surface = 'lens'; kind = 'draft'
    if (monaco?.surface === 'lens' && monaco.value === lens.value) {
      source = monaco.value; filePath = lens.range.filePath; range = monaco
    }
    result.selectionStatus = 'unavailable'
  } else if (state.preamblePreview && monaco?.surface === 'preamble') {
    result.surface = 'preamble'; kind = 'draft'
    source = monaco.value; filePath = monaco.filePath; range = monaco
  } else if (state.activeEditingSurface === 'source') {
    result.selectionStatus = 'unavailable'
    if (monaco?.surface === 'source' && monaco.filePath === state.activeSourceFilePath &&
      text(monaco.filePath) === monaco.value) {
      source = monaco.value; filePath = monaco.filePath; range = monaco
    }
  } else if (!state.documentComposition && !state.documentAnchor && state.selectedSourceRange) {
    filePath = state.selectedSourceRange.filePath
    source = text(filePath)
    result.selectionStatus = 'unavailable'
    if (source !== undefined && (!canonical || canonical.sourceRevision === workspace.sourceRevision)) range = createSourceSelectionForRange({ source, mainFilePath: filePath,
      selectedSourceRange: state.selectedSourceRange })
  }
  const file = filePath ? relative(filePath) : null
  if (!file || source === undefined || !range || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) ||
    range.start < 0 || range.end < range.start || range.end > source.length) return result
  const { start, end } = range
  result.selectionStatus = 'available'
  result.selection = { file, kind, start, end, text: source.slice(start, Math.min(end, start + 32768)),
    truncated: end - start > 32768, sourceSha256: kind === 'source' ? await hash(source) : null }
  return result
}

async function hashSource(source: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
