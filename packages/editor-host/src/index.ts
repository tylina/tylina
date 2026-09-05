import type { TylinaApi } from './document-intelligence'

/** Hosts supply only capabilities they actually implement. */
export type EditorHost = Partial<TylinaApi>
export type { TylinaApi } from './document-intelligence'
