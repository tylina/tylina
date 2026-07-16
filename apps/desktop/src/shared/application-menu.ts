export const APPLICATION_MENU_CHANNELS = {
  setSplitView: 'tylina:application-menu:set-split-view',
  setSlidesMode: 'tylina:application-menu:set-slides-mode',
  setSidebarVisible: 'tylina:application-menu:set-sidebar-visible',
  updateDisplayState: 'tylina:application-menu:update-display-state'
} as const

export const DISPLAY_MENU_ITEM_IDS = {
  splitView: 'tylina.display.split-view',
  slidesMode: 'tylina.display.slides-mode',
  sidebar: 'tylina.display.sidebar',
  terminal: 'tylina.display.terminal'
} as const

export interface ApplicationMenuDisplayState {
  splitView: boolean
  slidesMode: boolean
  sidebarVisible: boolean
  terminalVisible: boolean
}

export const DEFAULT_APPLICATION_MENU_DISPLAY_STATE: ApplicationMenuDisplayState = {
  splitView: false,
  slidesMode: false,
  sidebarVisible: false,
  terminalVisible: false
}

export interface ApplicationMenuApi {
  onSetSplitView(handler: (visible: boolean) => void): () => void
  onSetSlidesMode(handler: (visible: boolean) => void): () => void
  onSetSidebarVisible(handler: (visible: boolean) => void): () => void
  updateDisplayState(state: ApplicationMenuDisplayState): void
}

export function normalizeApplicationMenuDisplayState(
  value: unknown
): ApplicationMenuDisplayState | null {
  if (!isRecord(value)) return null
  if (
    typeof value.splitView !== 'boolean' ||
    typeof value.slidesMode !== 'boolean' ||
    typeof value.sidebarVisible !== 'boolean' ||
    typeof value.terminalVisible !== 'boolean'
  ) return null
  return {
    splitView: value.splitView,
    slidesMode: value.slidesMode,
    sidebarVisible: value.sidebarVisible,
    terminalVisible: value.terminalVisible
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
