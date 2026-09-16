import type { SidecarRequest } from '@tylina/document-intelligence/protocol'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { ToolRegistry, ToolResult } from '@tylina/agent-tools/registry'
import type { EmbeddedFileReader } from '@tylina/editor-host/workspace-file-system'
export type { EmbeddedFileReader, WorkspaceFileSystem, WorkspaceFileStat, WorkspaceDirectoryEntry, WorkspaceDirectoryPage, WorkspaceDirectoryPageRequest, WorkspaceFileContent } from '@tylina/editor-host/workspace-file-system'

import type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddedWorkspaceRemovals } from '@tylina/editor-host/embedded-workspace'
export type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddedWorkspaceRemovals } from '@tylina/editor-host/embedded-workspace'

export type RuntimeRequest =
  | { channel: 'compiler' | 'commands'; payload: SidecarRequest }
  | { channel: 'language'; type: 'request' | 'notification'; payload: { method: string; params: unknown } }

/** One owned runtime per embedding. A Node integration implements this over its authenticated transport. */
export interface EmbeddedRuntime {
  /** Forward cancellation to the engine owner. LSP resets must notify clients to discard their old mirrors. */
  request(request: RuntimeRequest, signal?: AbortSignal): Promise<unknown>
  onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void): () => void
  dispose(): void
}

export interface EmbeddingOptions {
  /** Cancels initialization and disposes this embedding's requests/runtime on workspace switch. */
  signal?: AbortSignal
  /** URL of the deployed embed.html, including a deployment subpath when applicable. */
  editorUrl: string | URL
  workspace: EmbeddedWorkspace
  /** Enable host refresh with an opaque initial storage version. Every save must return its acknowledged version. */
  workspaceRevision?: string
  /** Host-backed reads for compiler dependencies and explicitly opened files. */
  fileSystem?: EmbeddedFileReader
  onSave(workspace: EmbeddedWorkspace, context: { signal: AbortSignal; revision?: string; removals: EmbeddedWorkspaceRemovals }): Promise<EmbeddedWorkspaceSaveResult | void>
  /** Fresh snapshots are available through getWorkspace(); selection is supplied without cloning document bytes. */
  onChange?(selection?: Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>): void
  onError?(error: Error): void
  /** The host owns the Agent UI. Opening it does not send a prompt or start inference. */
  onOpenAgent?(): void | Promise<void>
  onOpenSource?(request: import('@tylina/editor-host/source-navigation').SourceNavigationRequest): void | Promise<void>
  /** Explicit Save shortcut after pending editor changes have reached onSave. */
  onSaveRequest?(): void | Promise<void>
  onHistory?(direction: 'undo' | 'redo', filePath?: string): void | Promise<void>
  createRuntime?(): EmbeddedRuntime
  /** Grant the host the Tylina document command and ordinary read/edit/write/remove/list tools. */
  tools?: boolean
  toolbar?: boolean
  theme?: 'light' | 'dark' | 'system'
  locale?: 'en' | 'zh-CN' | 'system'
}

export interface TylinaEditor {
  readonly element: HTMLIFrameElement
  getWorkspace(): Promise<EmbeddedWorkspace>
  /** Resolves false on a failed save, preserving the current edits. */
  save(): Promise<boolean>
  /** Flushes the old workspace before switching; a failed save leaves it open. */
  loadWorkspace(workspace: EmbeddedWorkspace, options?: { revision?: string }): Promise<void>
  /** Admit an externally persisted snapshot, retaining editor state and history. Stale host revisions are rejected. */
  refreshWorkspace(workspace: EmbeddedWorkspace, revision: EmbeddedWorkspaceRevision): Promise<void>
  setMode(mode: 'document' | 'split'): Promise<void>
  setTheme(theme: NonNullable<EmbeddingOptions['theme']>): Promise<void>
  /** Available only when tools: true was granted during initialization. */
  listTools(): Promise<ReturnType<ToolRegistry['definitions']>>
  callTool(name: string, input: unknown, options?: { signal?: AbortSignal }): Promise<ToolResult>
  dispose(): void
}

export type EmbeddingInitialization = Pick<EmbeddingOptions, 'workspace' | 'workspaceRevision' | 'toolbar' | 'theme' | 'locale' | 'tools'> & {
  runtime: 'wasm' | 'remote'
  agent?: 'host'
  sourceEditor?: 'host'
  history?: 'host'
  save?: 'host'
  fileSystem?: boolean
  directoryReader?: boolean
}
