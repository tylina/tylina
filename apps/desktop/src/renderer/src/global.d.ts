import type { TylinaApi } from '../../shared/document-intelligence'

declare global {
  interface Window {
    tylina?: TylinaApi
  }
}
