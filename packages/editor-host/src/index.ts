import type { TylinaApi } from './document-intelligence'
import type { WorkspaceLinksApi } from './workspace-links'

/** Hosts supply only capabilities they actually implement. */
export type EditorHost = Partial<TylinaApi> & {
  workspaceLinks?: WorkspaceLinksApi
  /** A host toolbar owns navigation; Document retains its contextual zoom reset. */
  chrome?: 'host'
  /** Embedded hosts own workspace selection; files and tools remain available. */
  workspaceNavigation?: false
}
export type { TylinaApi } from './document-intelligence'
