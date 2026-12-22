import type { IpcRenderer } from 'electron'

import type { ManagedSkillsApi } from '@tylina/editor-host/managed-skills'
import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'

export function createManagedSkillsPreload(
  ipcRenderer: Pick<IpcRenderer, 'invoke'>
): ManagedSkillsApi {
  return {
    list: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsList,
      request
    ),
    review: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsReview,
      request
    ),
    chooseArchive: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsChoose,
      request
    ),
    prepareArchive: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsPrepare,
      request
    ),
    commitArchive: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsCommit,
      request
    ),
    setEnabled: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsSetEnabled,
      request
    ),
    setTrust: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsSetTrust,
      request
    ),
    remove: (request) => ipcRenderer.invoke(
      WORKSPACE_AGENT_CHANNELS.managedSkillsRemove,
      request
    )
  }
}
