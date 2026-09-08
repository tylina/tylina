/** Only source and resource bytes. Paths are canonical, workspace-relative paths. */
export interface EmbeddedWorkspace {
  /** Optional ordinary native file and directory permissions, keyed by workspace-relative path. */
  entryModes?: Record<string, number>
  name: string
  mainFile: string | null
  activeFile?: string | null
  files: Record<string, string>
  resources?: Record<string, Uint8Array>
  folders?: string[]
  /** Metadata index, including files whose bytes have not been loaded. */
  filePaths?: string[]
}

/** Opaque storage versions supplied by the host; these are not editor source revisions. */
export interface EmbeddedWorkspaceRevision { expectedRevision: string; revision: string }
export interface EmbeddedWorkspaceSaveResult { revision: string }

/** Explicit removals relative to the workspace root. An incomplete index never implies deletion. */
export interface EmbeddedWorkspaceRemovals { removedFiles: string[]; removedFolders: string[] }
