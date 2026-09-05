import type { TylinaApi } from '@tylina/editor-host'
import type { PresenterAudienceApi } from '@tylina/editor-host/presenter'
/// <reference types="vite/client" />
declare global {
  interface Window {
    tylina?: TylinaApi
    tylinaPresenter?: PresenterAudienceApi
  }
}
