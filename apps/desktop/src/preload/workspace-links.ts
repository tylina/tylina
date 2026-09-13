import { invokeWorkspaceOperation } from './workspace-operation'
import type { IpcRenderer } from 'electron'
import { WORKSPACE_LINK_CHANNELS, type WorkspaceLinksApi } from '@tylina/editor-host/workspace-links'
import type { ApplicationLifecycleApi, WorkspaceOpenHandler } from '@tylina/editor-host/application-lifecycle'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceOpenRequest } from '@tylina/editor-host/workspace-navigation'
import type { WorkspaceView } from '@tylina/editor-host/workspace-address'

export function createWorkspaceLinksPreload(ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>) {
  let openWorkspace: WorkspaceOpenHandler | undefined
  let cancelWorkspaceOpen: (() => void) | undefined
  let pending: string | undefined
  const show = new Set<(mode: 'open' | 'share') => void>()
  const emitShow = () => { for (const handler of show) handler('open') }
  ipc.on(WORKSPACE_LINK_CHANNELS.show, emitShow)
  const cancel = (id: string) => {
    if (pending !== id) return
    pending = undefined
    cancelWorkspaceOpen?.()
    void ipc.invoke(WORKSPACE_LINK_CHANNELS.cancel, id).catch(() => {})
  }
  const lifecycle: Pick<ApplicationLifecycleApi, 'onOpenWorkspace' | 'onCancelWorkspaceOpen'> = {
    onOpenWorkspace(handler) { openWorkspace = handler; return () => { if (openWorkspace === handler) openWorkspace = undefined } },
    onCancelWorkspaceOpen(handler) { cancelWorkspaceOpen = handler; return () => { if (cancelWorkspaceOpen === handler) cancelWorkspaceOpen = undefined } }
  }
  const api: WorkspaceLinksApi = {
    storage: 'filesystem',
    show: emitShow,
    onShow(handler) { show.add(handler); return () => { show.delete(handler) } },
    onProgress() { return () => {} },
    cancel,
    async open(request) {
      if (!openWorkspace) return false
      if (pending) cancel(pending)
      pending = request.id
      const location: Pick<WorkspaceOpenRequest, 'main' | 'file'> = {}
      let view: WorkspaceView | undefined
      try {
        const opened = await openWorkspace(location, async () => {
          const prepared: { result: PersistedWorkspaceOpenResult; main?: string | null; file?: string | null; view?: WorkspaceView } | null =
            await invokeWorkspaceOperation(WORKSPACE_LINK_CHANNELS.open, request, ipc)
          if (pending !== request.id || !prepared) return null
          location.main = prepared.main; location.file = prepared.file; view = prepared.view
          return prepared.result
        })
        if (opened && view) await ipc.invoke(WORKSPACE_LINK_CHANNELS.view, view)
        return opened
      } finally { if (pending === request.id) pending = undefined }
    },
    async share() { throw new Error('Use the repository URL to share this local workspace') }
  }
  return { api, lifecycle }
}
