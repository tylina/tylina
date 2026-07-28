import type { PersistedRecentEntry } from './workspace-persistence'

export const APPLICATION_MENU_CHANNELS = {
  newDraft: 'tylina:application-menu:new-draft',
  openWorkspaceItem: 'tylina:application-menu:open-workspace-item',
  openRecentEntry: 'tylina:application-menu:open-recent-entry',
  saveWorkspace: 'tylina:application-menu:save-workspace',
  saveWorkspaceAs: 'tylina:application-menu:save-workspace-as',
  find: 'tylina:application-menu:find',
  findNext: 'tylina:application-menu:find-next',
  findPrevious: 'tylina:application-menu:find-previous',
  setSplitView: 'tylina:application-menu:set-split-view',
  setSlidesMode: 'tylina:application-menu:set-slides-mode',
  setSidebarVisible: 'tylina:application-menu:set-sidebar-visible',
  showNodes: 'tylina:application-menu:show-nodes',
  updateDisplayState: 'tylina:application-menu:update-display-state',
  updateFileState: 'tylina:application-menu:update-file-state'
} as const

export const DISPLAY_MENU_ITEM_IDS = {
  splitView: 'tylina.display.split-view',
  slidesMode: 'tylina.display.slides-mode',
  sidebar: 'tylina.display.sidebar',
  agent: 'tylina.display.agent',
  terminal: 'tylina.display.terminal'
} as const

export interface ApplicationMenuDisplayState {
  splitView: boolean
  slidesMode: boolean
  sidebarVisible: boolean
  agentVisible: boolean
  terminalVisible: boolean
}

export interface ApplicationMenuFileState {
  canSave: boolean
  canShowHistory: boolean
  recentEntries: PersistedRecentEntry[]
}

export const DEFAULT_APPLICATION_MENU_FILE_STATE: ApplicationMenuFileState = {
  canSave: false,
  canShowHistory: false,
  recentEntries: []
}

export const DEFAULT_APPLICATION_MENU_DISPLAY_STATE: ApplicationMenuDisplayState = {
  splitView: false,
  slidesMode: false,
  sidebarVisible: false,
  agentVisible: false,
  terminalVisible: false
}

export interface ApplicationMenuApi {
  onNewDraft(handler: () => void): () => void
  onOpenWorkspaceItem(handler: (kind: 'file' | 'workspace') => void): () => void
  onOpenRecentEntry(handler: (entry: PersistedRecentEntry) => void): () => void
  onSaveWorkspace(handler: () => void): () => void
  onSaveWorkspaceAs(handler: () => void): () => void
  onFind(handler: () => void): () => void
  onFindNext(handler: () => void): () => void
  onFindPrevious(handler: () => void): () => void
  onSetSplitView(handler: (visible: boolean) => void): () => void
  onSetSlidesMode(handler: (visible: boolean) => void): () => void
  onSetSidebarVisible(handler: (visible: boolean) => void): () => void
  onShowNodes(handler: () => void): () => void
  updateDisplayState(state: ApplicationMenuDisplayState): void
  updateFileState(state: ApplicationMenuFileState): void
}

export function normalizeApplicationMenuDisplayState(
  value: unknown
): ApplicationMenuDisplayState | null {
  if (!isRecord(value)) return null
  if (
    typeof value.splitView !== 'boolean' ||
    typeof value.slidesMode !== 'boolean' ||
    typeof value.sidebarVisible !== 'boolean' ||
    typeof value.agentVisible !== 'boolean' ||
    typeof value.terminalVisible !== 'boolean'
  ) return null
  return {
    splitView: value.splitView,
    slidesMode: value.slidesMode,
    sidebarVisible: value.sidebarVisible,
    agentVisible: value.agentVisible,
    terminalVisible: value.terminalVisible
  }
}

export function normalizeApplicationMenuFileState(
  value: unknown
): ApplicationMenuFileState | null {
  if (
    !isRecord(value) ||
    typeof value.canSave !== 'boolean' ||
    typeof value.canShowHistory !== 'boolean' ||
    !Array.isArray(value.recentEntries)
  ) {
    return null
  }
  const recentEntries = value.recentEntries.filter(isPersistedRecentEntry)
  return {
    canSave: value.canSave,
    canShowHistory: value.canShowHistory,
    recentEntries
  }
}

function isPersistedRecentEntry(value: unknown): value is PersistedRecentEntry {
  if (!isRecord(value)) return false
  return (
    (value.kind === 'untitled' || value.kind === 'workspace' || value.kind === 'file') &&
    typeof value.rootPath === 'string' &&
    (value.mainFilePath === null || typeof value.mainFilePath === 'string') &&
    typeof value.label === 'string' &&
    typeof value.updatedAt === 'number'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
