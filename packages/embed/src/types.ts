import type { SidecarRequest } from '@tylina/document-intelligence/protocol'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'

import type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'
export type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'

export type RuntimeRequest =
  | { channel: 'compiler' | 'commands'; payload: SidecarRequest }
  | { channel: 'language'; type: 'request' | 'notification'; payload: { method: string; params: unknown } }

/** One owned runtime per embedding. A Node integration implements this over its authenticated transport. */
export interface EmbeddedRuntime {
  request(request: RuntimeRequest): Promise<unknown>
  onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void): () => void
  dispose(): void
}

export interface EmbeddingOptions {
  /** URL of the deployed embed.html, including a deployment subpath when applicable. */
  editorUrl: string | URL
  workspace: EmbeddedWorkspace
  onSave(workspace: EmbeddedWorkspace, context: { signal: AbortSignal }): Promise<void>
  /** Fresh source/resource snapshots are available through getWorkspace(). */
  onChange?(): void
  onError?(error: Error): void
  createRuntime?(): EmbeddedRuntime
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
  loadWorkspace(workspace: EmbeddedWorkspace): Promise<void>
  setMode(mode: 'document' | 'split'): Promise<void>
  setTheme(theme: NonNullable<EmbeddingOptions['theme']>): Promise<void>
  dispose(): void
}

export type EmbeddingInitialization = Pick<EmbeddingOptions, 'workspace' | 'toolbar' | 'theme' | 'locale'> & {
  runtime: 'wasm' | 'remote'
}
