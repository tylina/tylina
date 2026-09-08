/** A filesystem capability scoped to one workspace, independent of its execution platform.
 * Paths are canonical workspace-relative paths; the empty path denotes the root directory.
 * Providers own containment, permissions and symlink policy. Versions are opaque.
 */
export interface WorkspaceFileStat {
  kind: 'file' | 'directory'
  version: string
  size?: number
  mode?: number
}
export interface WorkspaceDirectoryEntry extends WorkspaceFileStat { name: string }
export interface WorkspaceDirectoryPageRequest { cursor?: string; limit: number }
export interface WorkspaceDirectoryPage {
  entries: WorkspaceDirectoryEntry[]
  nextCursor: string | null
  /** Opaque directory identity/version. A changed directory invalidates a continuation. */
  version: string
}
export interface WorkspaceFileContent { bytes: Uint8Array; version: string; mode?: number }
export interface WorkspaceFileSystem {
  stat(path: string, signal?: AbortSignal): Promise<WorkspaceFileStat | null>
  /** Direct children and metadata only; never read file contents to list a directory. */
  readDirectory(path: string, signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]>
  /** Optional bounded metadata discovery. Cursors belong to this directory and provider. */
  readDirectoryPage?(path: string, request: WorkspaceDirectoryPageRequest, signal?: AbortSignal): Promise<WorkspaceDirectoryPage>
  /** Null means absent, not forbidden or failed. Reads preserve every byte, including BOM/CRLF. */
  readFile(path: string, signal?: AbortSignal): Promise<WorkspaceFileContent | null>
}

/** Reading and saving are separate capabilities. A partial snapshot never authorizes
 * deleting unseen files. Hosts retain their own guarded/transactional write boundary.
 */
export interface EmbeddedFileReader {
  readFile(path: string, signal?: AbortSignal): Promise<WorkspaceFileContent | null>
  /** Optional lazy directory discovery. Only direct children, with a maximum of 4096 entries. */
  readDirectory?(path: string, signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]>
}
