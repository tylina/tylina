import type { TylinaApi } from './document-intelligence'
import type { WorkspaceLinksApi } from './workspace-links'
import type { WorkspaceGitApi } from './workspace-git'

/** Hosts supply only capabilities they actually implement. */
export type EditorHost = Partial<TylinaApi> & {
  /** Optional host conversation entry point, separate from the embedded Agent runtime. */
  agentNavigation?: { open(): void }
  sourceNavigation?: import('./source-navigation').SourceNavigationApi
  sourceHistory?: { run(direction: 'undo' | 'redo', filePath?: string): void }
  workspaceLinks?: WorkspaceLinksApi
  workspaceGit?: WorkspaceGitApi
  citationMetadata?: import('./citation-metadata').CitationMetadataApi
  /** Renderer-owned document controls can be placed in the host's toolbar. */
  chrome?: { documentControls: HTMLElement }
  /** Embedded hosts own workspace selection; files and tools remain available. */
  workspaceNavigation?: false
}
export type { TylinaApi } from './document-intelligence'
