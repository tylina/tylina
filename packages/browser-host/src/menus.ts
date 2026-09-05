import type { ApplicationMenuApi, ApplicationMenuDisplayState, ApplicationMenuFileState } from '@tylina/editor-host/application-menu'
import { DEFAULT_APPLICATION_MENU_DISPLAY_STATE, DEFAULT_APPLICATION_MENU_FILE_STATE } from '@tylina/editor-host/application-menu'
import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'
import { createEvent } from './events'

export function createBrowserMenus() {
  const commands = {
    newDraft: createEvent(), openWorkspaceItem: createEvent<'file' | 'workspace'>(), openRecentEntry: createEvent<PersistedRecentEntry>(),
    saveWorkspace: createEvent(), saveWorkspaceAs: createEvent(), find: createEvent(), findNext: createEvent(), findPrevious: createEvent(),
    setSplitView: createEvent<boolean>(), setSlidesMode: createEvent<boolean>(), setSidebarVisible: createEvent<boolean>(), showNodes: createEvent()
  }
  let displayState = DEFAULT_APPLICATION_MENU_DISPLAY_STATE
  let fileState = DEFAULT_APPLICATION_MENU_FILE_STATE
  const change = createEvent()
  const api: ApplicationMenuApi = {
    onNewDraft: commands.newDraft.subscribe, onOpenWorkspaceItem: commands.openWorkspaceItem.subscribe,
    onOpenRecentEntry: commands.openRecentEntry.subscribe, onSaveWorkspace: commands.saveWorkspace.subscribe,
    onSaveWorkspaceAs: commands.saveWorkspaceAs.subscribe, onFind: commands.find.subscribe,
    onFindNext: commands.findNext.subscribe, onFindPrevious: commands.findPrevious.subscribe,
    onSetSplitView: commands.setSplitView.subscribe, onSetSlidesMode: commands.setSlidesMode.subscribe,
    onSetSidebarVisible: commands.setSidebarVisible.subscribe, onShowNodes: commands.showNodes.subscribe,
    updateDisplayState(state: ApplicationMenuDisplayState) { displayState = state; change.emit() },
    updateFileState(state: ApplicationMenuFileState) { fileState = state; change.emit() }
  }
  return { api, commands, getState: () => ({ displayState, fileState }), subscribe: change.subscribe,
    dispose() { Object.values(commands).forEach((event) => event.clear()); change.clear() } }
}
