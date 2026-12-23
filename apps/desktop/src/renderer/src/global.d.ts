import type { DesktopTylinaApi } from '../../model-connections-bridge'
import type { PresenterAudienceApi } from '@tylina/editor-host/presenter'
/// <reference types="vite/client" />
declare global {
  interface Window {
    tylina?: DesktopTylinaApi
    tylinaPresenter?: PresenterAudienceApi
  }
}
