import type { WorkspaceState } from '@tylina/document-intelligence'

import type { EditorState, SourceSelection } from '../editor/state'
import type { WorkspaceSourceSnapshot } from '../editor/source-repository/types'
import { readActiveMonacoCommandSelection } from '../source-editor/monaco/active-editor-command'

export interface ActivePreambleEditSession {
  filePath: string
  source: string
  selection: SourceSelection
}

export function captureActivePreambleEditSession({
  state,
  snapshot
}: {
  state: EditorState
  snapshot: WorkspaceSourceSnapshot
}): ActivePreambleEditSession | null {
  if (
    state.activeEditingSurface !== 'preamble' ||
    state.workspace.rootPath !== snapshot.rootPath ||
    state.workspace.sourceRevision !== snapshot.sourceRevision
  ) return null

  const active = readActiveMonacoCommandSelection()
  const filePath = active?.filePath
  if (!active || active.surface !== 'preamble' || !filePath ||
      !snapshot.files.has(filePath)) return null
  const expectedSource = state.preamblePreview?.filePath === filePath
    ? state.preamblePreview.draftSource
    : state.workspace.files[filePath]?.contents
  if (
    expectedSource === undefined ||
    active.value !== expectedSource ||
    active.start < 0 ||
    active.end < active.start ||
    active.end > active.value.length
  ) return null

  return {
    filePath,
    source: active.value,
    selection: { start: active.start, end: active.end }
  }
}

export function isCurrentActivePreambleEditSession(
  session: ActivePreambleEditSession
): boolean {
  const active = readActiveMonacoCommandSelection()
  return Boolean(
    active?.surface === 'preamble' &&
    active.filePath === session.filePath &&
    active.value === session.source &&
    active.start === session.selection.start &&
    active.end === session.selection.end
  )
}

export function applyPreambleSourceToWorkspace({
  workspace,
  filePath,
  source
}: {
  workspace: WorkspaceState
  filePath: string
  source: string
}): WorkspaceState {
  const file = workspace.files[filePath]
  if (!file) throw new Error('stale')
  if (file.contents === source) return workspace
  return {
    ...workspace,
    files: {
      ...workspace.files,
      [filePath]: { ...file, contents: source }
    }
  }
}
