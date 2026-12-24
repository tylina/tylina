import type { WorkspaceFile, WorkspaceResource } from '@tylina/document-intelligence'

export const WORKSPACE_PERSISTENCE_CHANNELS = {
  loadSession: 'tylina:workspace-persistence:load-session',
  saveSession: 'tylina:workspace-persistence:save-session',
  saveWorkspace: 'tylina:workspace-persistence:save-workspace',
  saveWorkspaceAs: 'tylina:workspace-persistence:save-workspace-as',
  openWorkspaceItem: 'tylina:workspace-persistence:open-workspace-item',
  openTypstFile: 'tylina:workspace-persistence:open-typst-file',
  openTypstPath: 'tylina:workspace-persistence:open-typst-path',
  openWorkspaceFolder: 'tylina:workspace-persistence:open-workspace-folder',
  openRecentEntry: 'tylina:workspace-persistence:open-recent-entry',
  deleteRecentEntry: 'tylina:workspace-persistence:delete-recent-entry',
  renameRecentEntry: 'tylina:workspace-persistence:rename-recent-entry',
  createWorkspaceEntry: 'tylina:workspace-persistence:create-workspace-entry',
  renameWorkspaceEntry: 'tylina:workspace-persistence:rename-workspace-entry',
  moveWorkspaceEntry: 'tylina:workspace-persistence:move-workspace-entry',
  importWorkspaceEntries: 'tylina:workspace-persistence:import-workspace-entries',
  preparePastedWorkspaceImage: 'tylina:workspace-persistence:prepare-pasted-workspace-image',
  importRichPasteImages: 'tylina:workspace-persistence:import-rich-paste-images',
  deleteWorkspaceEntry: 'tylina:workspace-persistence:delete-workspace-entry',
  revealWorkspacePath: 'tylina:workspace-persistence:reveal-workspace-path',
  showWorkspacePathInfo: 'tylina:workspace-persistence:show-workspace-path-info',
  openWorkspacePath: 'tylina:workspace-persistence:open-workspace-path',
  copyWorkspacePath: 'tylina:workspace-persistence:copy-workspace-path',
  copyWorkspaceText: 'tylina:workspace-persistence:copy-workspace-text',
  refreshWorkspaceFolder: 'tylina:workspace-persistence:refresh-workspace-folder',
  restoreWorkspaceMainFile: 'tylina:workspace-persistence:restore-workspace-main-file',
  readWorkspaceTextFile: 'tylina:workspace-persistence:read-workspace-text-file',
  readWorkspaceFile: 'tylina:workspace-persistence:read-workspace-file',
  readWorkspaceDirectoryEntries: 'tylina:workspace-persistence:read-directory-entries',
  setWorkspaceFolderWatch: 'tylina:workspace-persistence:set-workspace-folder-watch',
  workspaceFolderChanged: 'tylina:workspace-persistence:workspace-folder-changed'
} as const

export const WORKSPACE_RECENT_ENTRY_LIMIT = 20

export function createTypstSourceSummary(source: string | undefined): string | null {
  if (!source) {
    return null
  }

  const firstContentLine = source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('//'))
  if (!firstContentLine) {
    return null
  }

  return stripTypstPreviewMarker(firstContentLine).slice(0, 80)
}

export function stripTypstPreviewMarker(line: string): string {
  const heading = line.match(/^=+\s+(.+)$/u)
  if (heading) {
    return heading[1].trim()
  }

  const listItem = line.match(/^[-+]\s+(.+)$/u)
  if (listItem) {
    return listItem[1].trim()
  }

  const termItem = line.match(/^\/\s*([^:]+):\s*(.*)$/u)
  if (termItem) {
    const term = termItem[1].trim()
    const description = termItem[2].trim()
    return description ? `${term}: ${description}` : term
  }

  return line
}

export type PersistedEditorMode = 'document' | 'split'
export type PersistedRecentEntryKind = 'untitled' | 'workspace' | 'file'
export type WorkspaceEntryCreateKind = 'file' | 'folder'
export type DocumentFileVisibility = 'visible' | 'invisible'
export interface DocumentFileNavigationPolicy {
  focusFilePath: string | null
  visibilityOverrides: Record<string, DocumentFileVisibility>
}
export type WorkspaceItemSelection =
  | { kind: 'file'; path: string }
  | { kind: 'workspace'; path: string }

export interface PersistedWorkspaceRecord {
  entryModes?: Record<string, number>
  rootPath: string
  mainFilePath: string | null
  rootAccess?: 'memory' | 'filesystem'
  diskRevision?: string
  filePaths?: string[]
  activeSourceFilePath: string | null
  documentFileNavigationPolicy?: DocumentFileNavigationPolicy
  folders?: string[]
  files: Record<string, WorkspaceFile>
  resources: Record<string, WorkspaceResource>
}

export interface PersistedRecentEntry {
  kind: PersistedRecentEntryKind
  rootPath: string
  mainFilePath: string | null
  documentFileNavigationPolicy?: DocumentFileNavigationPolicy
  label: string
  contentSummary?: string | null
  updatedAt: number
}

export interface PersistedWorkspaceSession {
  version: 1
  updatedAt: number
  sidebarCollapsed: boolean
  currentWorkspaceRootPath: string
  currentRecentEntryKind?: PersistedRecentEntryKind
  activeSourceFilePath: string | null
  mode: PersistedEditorMode
  workspaces: PersistedWorkspaceRecord[]
  recentEntries: PersistedRecentEntry[]
}

export interface PersistedWorkspaceSessionReference {
  workspaceRootPath: string
  activeSourceFilePath: string | null
  entry: PersistedRecentEntry
}

export interface WorkspaceSessionSaveRequest {
  version: 2
  updatedAt: number
  sidebarCollapsed: boolean
  mode: PersistedEditorMode
  currentWorkspace: PersistedWorkspaceSessionReference
  draftWorkspace?: PersistedWorkspaceRecord
  draftBaseline?: PersistedWorkspaceRecord
  recentEntries: PersistedRecentEntry[]
}

export type WorkspaceSessionSaveResult =
  | { status: 'metadata-only' }
  | { status: 'saved'; workspace: PersistedWorkspaceRecord }
  | { status: 'conflict'; rootPath: string }

export interface PersistedWorkspaceOpenResult {
  workspace: PersistedWorkspaceRecord
  recentEntry: PersistedRecentEntry
}

export interface WorkspaceSaveRequest {
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord
  scope?: 'file' | 'workspace'
}

export type WorkspaceSaveResult =
  | {
      status: 'saved'
      workspace: PersistedWorkspaceRecord
    }
  | {
      status: 'conflict'
      paths: string[]
    }
  | {
      status: 'read-only'
      paths: string[]
    }

export interface WorkspaceSaveAsRequest {
  workspace: PersistedWorkspaceRecord
  suggestedName: string
}

export type WorkspaceSaveAsResult =
  | {
      status: 'saved'
      result: PersistedWorkspaceOpenResult
    }
  | {
      status: 'conflict'
      paths: string[]
    }
  | {
      status: 'cancelled'
    }

export interface WorkspaceEntryMutationBase {
  rootPath: string
  currentMainFilePath: string | null
}

export interface WorkspaceCreateEntryRequest extends WorkspaceEntryMutationBase {
  parentPath: string
  name: string
  kind: WorkspaceEntryCreateKind
}

export interface WorkspaceRenameEntryRequest extends WorkspaceEntryMutationBase {
  path: string
  name: string
}

export interface WorkspaceDeleteEntryRequest extends WorkspaceEntryMutationBase {
  path: string
}

export interface WorkspaceMoveEntryRequest extends WorkspaceEntryMutationBase {
  path: string
  targetParentPath: string
}

export interface WorkspaceImportEntriesRequest extends WorkspaceEntryMutationBase {
  sourcePaths: string[]
  targetParentPath: string
}

/** Browser-selected files are bytes, never native filesystem paths. */
export interface WorkspaceImportFilesRequest extends WorkspaceEntryMutationBase {
  files: File[]
  targetParentPath: string
  /** Explicit resource import validates bytes before publishing them to the workspace. */
  resourceKind?: 'font'
}

export interface WorkspacePastedImagePrepareRequest {
  rootPath: string
  sourceFilePath: string
  mimeType: string
  contentsBase64: string
  suggestedName?: string
}

export interface WorkspacePreparedResource {
  resource: WorkspaceResource
  relativePath: string
}

export type WorkspacePastedImagePrepareResult = WorkspacePreparedResource



export interface WorkspaceRichPasteImageRequest {
  id: number
  url: string
}

export interface WorkspaceRichPasteImagesImportRequest {
  rootPath: string
  sourceFilePath: string
  images: WorkspaceRichPasteImageRequest[]
}

export type WorkspaceRichPasteImageSkipReason =
  | 'download-failed'
  | 'invalid-url'
  | 'private-host'
  | 'too-large'
  | 'unsupported-protocol'
  | 'unsupported-type'

export type WorkspaceRichPasteImageImportResult =
  | ({ id: number; status: 'prepared' } & WorkspacePastedImagePrepareResult)
  | { id: number; status: 'skipped'; reason: WorkspaceRichPasteImageSkipReason }

export interface WorkspaceRichPasteImagesImportResult {
  images: WorkspaceRichPasteImageImportResult[]
}

export interface WorkspacePathMove {
  fromPath: string
  toPath: string
}

export interface WorkspaceRecentEntryRenameRequest {
  entry: PersistedRecentEntry
  name: string
}

export interface WorkspaceRecentEntryRenameResult {
  entry: PersistedRecentEntry
  pathMove: WorkspacePathMove | null
}

export interface WorkspaceRenameEntryResult {
  workspace: PersistedWorkspaceRecord
  pathMove: WorkspacePathMove
}

export interface WorkspaceFolderRefreshRequest {
  rootPath: string
  currentMainFilePath: string | null
  scope?: 'file' | 'workspace'
  /** Materialized text or resource bytes; paths not listed here remain metadata only. */
  loadedFilePaths?: string[]
  filePaths?: string[]
  resourcePaths?: string[]
}

export type WorkspaceFolderRefreshResult =
  | {
      status: 'available'
      workspace: PersistedWorkspaceRecord
    }
  | {
      status: 'main-missing'
      mainFilePath: string
    }
  | {
      status: 'unavailable'
    }

export type WorkspaceMainFileRestoreResult =
  | {
      status: 'restored'
      workspace: PersistedWorkspaceRecord
    }
  | {
      status: 'conflict' | 'read-only' | 'parent-missing'
      paths: string[]
    }

export interface WorkspaceTextFileReadRequest {
  rootPath: string
  path: string
}

export interface WorkspaceFolderChangedEvent {
  rootPath: string
  changedPaths?: string[]
  /** Explicit main selection from an atomic host edit, including deliberate deletion. */
  mainFilePath?: string | null
}

export interface WorkspacePathActionRequest {
  rootPath: string
  path: string
}

export interface WorkspacePersistenceApi {
  loadSession(): Promise<PersistedWorkspaceSession | null>
  saveSession(request: WorkspaceSessionSaveRequest): Promise<WorkspaceSessionSaveResult>
  saveWorkspace(request: WorkspaceSaveRequest): Promise<WorkspaceSaveResult>
  saveWorkspaceAs(request: WorkspaceSaveAsRequest): Promise<WorkspaceSaveAsResult>
  openWorkspaceItem(): Promise<PersistedWorkspaceOpenResult | null>
  openTypstFile(): Promise<PersistedWorkspaceOpenResult | null>
  openTypstPath(path: string): Promise<PersistedWorkspaceOpenResult | null>
  openWorkspaceFolder(): Promise<PersistedWorkspaceOpenResult | null>
  openRecentEntry(entry: PersistedRecentEntry): Promise<PersistedWorkspaceOpenResult | null>
  deleteRecentEntry(entry: PersistedRecentEntry, options?: { deleteContents: boolean }): Promise<void>
  renameRecentEntry(
    request: WorkspaceRecentEntryRenameRequest
  ): Promise<WorkspaceRecentEntryRenameResult | null>
  createWorkspaceEntry(
    request: WorkspaceCreateEntryRequest
  ): Promise<PersistedWorkspaceRecord | null>
  renameWorkspaceEntry(
    request: WorkspaceRenameEntryRequest
  ): Promise<WorkspaceRenameEntryResult | null>
  moveWorkspaceEntry(
    request: WorkspaceMoveEntryRequest
  ): Promise<WorkspaceRenameEntryResult | null>
  importWorkspaceEntries(
    request: WorkspaceImportEntriesRequest
  ): Promise<PersistedWorkspaceRecord | null>
  /** Prepare bytes and a unique path; persistence happens only after canonical acceptance and save. */
  preparePastedWorkspaceImage(
    request: WorkspacePastedImagePrepareRequest
  ): Promise<WorkspacePastedImagePrepareResult>
  importRichPasteImages(
    request: WorkspaceRichPasteImagesImportRequest
  ): Promise<WorkspaceRichPasteImagesImportResult>
  deleteWorkspaceEntry(
    request: WorkspaceDeleteEntryRequest
  ): Promise<PersistedWorkspaceRecord | null>
  importWorkspaceFiles?(request: WorkspaceImportFilesRequest): Promise<PersistedWorkspaceRecord | null>
  resolveDroppedFilePath?(file: File): string
  revealWorkspacePath?(request: WorkspacePathActionRequest): Promise<void>
  showWorkspacePathInfo(request: WorkspacePathActionRequest): Promise<void>
  openWorkspacePath(request: WorkspacePathActionRequest): Promise<void>
  copyWorkspacePath(request: WorkspacePathActionRequest): Promise<void>
  copyWorkspaceText(text: string): Promise<void>
  refreshWorkspaceFolder(
    request: WorkspaceFolderRefreshRequest
  ): Promise<WorkspaceFolderRefreshResult>
  restoreWorkspaceMainFile(
    request: WorkspaceSaveRequest
  ): Promise<WorkspaceMainFileRestoreResult>
  readWorkspaceTextFile(request: WorkspaceTextFileReadRequest): Promise<WorkspaceFile | null>
  /** Read one file through the host filesystem without scanning or snapshotting its workspace. */
  readWorkspaceFile?(request: WorkspacePathActionRequest, signal?: AbortSignal): Promise<import('./workspace-file-system').WorkspaceFileContent | null>
  readWorkspaceDirectoryEntries?(request: WorkspacePathActionRequest, signal?: AbortSignal): Promise<import('./workspace-file-system').WorkspaceDirectoryEntry[]>
  /** Populate only the requested directory's metadata, without reading file contents. */
  readWorkspaceDirectory?(request: WorkspacePathActionRequest, signal?: AbortSignal): Promise<void>
  /** Only admitted files supplement the root watch; hosts must not enumerate a tree to build this list. */
  setWorkspaceFolderWatch(rootPath: string | null, filePaths?: readonly string[]): Promise<void>
  onWorkspaceFolderChanged(handler: (event: WorkspaceFolderChangedEvent) => void): () => void
}
