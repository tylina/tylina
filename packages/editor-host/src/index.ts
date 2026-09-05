import type { TylinaApi } from './document-intelligence'

/** Hosts supply only capabilities they actually implement. */
export type EditorHost = Partial<TylinaApi> & {
  /** A host toolbar owns navigation; Document retains its contextual zoom reset. */
  chrome?: 'host'
}
export type { TylinaApi } from './document-intelligence'
