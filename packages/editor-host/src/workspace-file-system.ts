/** A filesystem capability scoped to one workspace, independent of its execution platform.
 * Paths are canonical workspace-relative paths; the empty path denotes the root directory.
 * Providers own containment, permissions and symlink policy. Versions are opaque.
 */
export interface WorkspaceFileStat {
  kind: 'file' | 'directory'
  version: string
  size?: number
}
export interface WorkspaceDirectoryEntry extends WorkspaceFileStat { name: string }
export interface WorkspaceFileContent { bytes: Uint8Array; version: string }
export interface WorkspaceFileSystem {
  stat(path: string, signal?: AbortSignal): Promise<WorkspaceFileStat | null>
  /** Direct children and metadata only; never read file contents to list a directory. */
  readDirectory(path: string, signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]>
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
