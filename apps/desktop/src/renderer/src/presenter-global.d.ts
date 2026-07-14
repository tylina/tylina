import type { PresenterAudienceApi } from '../../shared/presenter'

declare global {
  interface Window {
    tylinaPresenter?: PresenterAudienceApi
  }
}
