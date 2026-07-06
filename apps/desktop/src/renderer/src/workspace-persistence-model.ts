import { createWorkspaceState, type WorkspaceState } from '@tylina/document-intelligence'

import type {
  PersistedEditorMode,
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession
} from '../../shared/workspace-persistence'
import {
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  createInitialLoadingEditorStateFromWorkspace,
  type EditorState
} from './editor-state'

export function createPersistedWorkspaceSessionFromEditorState({
  state,
  sidebarCollapsed,
  now = Date.now()
}: {
  state: EditorState
  sidebarCollapsed: boolean
  now?: number
}): PersistedWorkspaceSession {
  const workspaceRecord = createPersistedWorkspaceRecord({
    workspace: state.workspace,
    activeSourceFilePath: state.activeSourceFilePath
  })

  return {
    version: 1,
    updatedAt: now,
    sidebarCollapsed,
    currentWorkspaceRootPath: state.workspace.rootPath,
    activeSourceFilePath: state.activeSourceFilePath,
    mode: createPersistedEditorMode(state.mode),
    workspaces: [workspaceRecord],
    recentEntries: [createRecentEntryFromWorkspaceRecord(workspaceRecord, now)]
  }
}

export function createEditorStateFromPersistedWorkspaceSession(
  session: PersistedWorkspaceSession | null,
  {
    hasDocumentIntelligence
  }: {
    hasDocumentIntelligence: boolean
  }
): EditorState {
  if (!session) {
    return hasDocumentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  }

  const record =
    session.workspaces.find(
      (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
    ) ?? session.workspaces[0]
  const workspace = record ? createWorkspaceFromPersistedRecord(record) : null

  if (!workspace) {
    return hasDocumentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  }

  const restoredState = hasDocumentIntelligence
    ? createInitialLoadingEditorStateFromWorkspace(workspace)
    : createInitialEditorStateFromWorkspace(workspace)
  const activeSourceFilePath = workspace.files[session.activeSourceFilePath]
    ? session.activeSourceFilePath
    : workspace.files[record.activeSourceFilePath]
      ? record.activeSourceFilePath
      : workspace.mainFilePath

  return {
    ...restoredState,
    mode: session.mode,
    activeEditingSurface: session.mode === 'split' ? 'source' : 'document',
    activeSourceFilePath
  }
}

function createPersistedWorkspaceRecord({
  workspace,
  activeSourceFilePath
}: {
  workspace: WorkspaceState
  activeSourceFilePath: string
}): PersistedWorkspaceRecord {
  return {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    activeSourceFilePath,
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => [
        path,
        { path: file.path, contents: file.contents }
      ])
    ),
    resources: Object.fromEntries(
      Object.entries(workspace.resources).map(([path, resource]) => [
        path,
        { ...resource }
      ])
    )
  }
}

function createWorkspaceFromPersistedRecord(
  record: PersistedWorkspaceRecord
): WorkspaceState | null {
  if (!record.mainFilePath.endsWith('.typ') || !record.files[record.mainFilePath]) {
    return null
  }

  return createWorkspaceState({
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    files: Object.fromEntries(
      Object.entries(record.files).map(([path, file]) => [path, file.contents])
    ),
    resources: record.resources
  })
}

function createRecentEntryFromWorkspaceRecord(
  record: PersistedWorkspaceRecord,
  updatedAt: number
): PersistedRecentEntry {
  const isUntitled = normalizePath(record.rootPath) === '/untitled'

  return {
    kind: isUntitled ? 'untitled' : 'workspace',
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    label: isUntitled ? 'Untitled' : basename(record.rootPath),
    updatedAt
  }
}

function createPersistedEditorMode(mode: EditorState['mode']): PersistedEditorMode {
  return mode === 'split' || mode === 'source' ? 'split' : 'document'
}

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}

function basename(path: string): string {
  const normalizedPath = normalizePath(path)
  const segments = normalizedPath.split('/').filter(Boolean)
  return segments.at(-1) ?? normalizedPath
}
