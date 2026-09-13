import { basename } from 'node:path'
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import { dialog } from 'electron'
import { cloneRepository, repositoryCloneAddress } from '@tylina/node-runtime/repository-clone'
import { WORKSPACE_LINK_CHANNELS, type WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { APPLICATION_MENU_CHANNELS } from '@tylina/editor-host/application-menu'
import { translate, type AppLocale } from '@tylina/editor-host/locale'
import type { WorkspacePersistenceService } from './workspace-persistence/service'

export function registerWorkspaceLinksIpc(
  ipc: Pick<IpcMain, 'handle'>,
  service: WorkspacePersistenceService,
  getWindow: () => BrowserWindow | null,
  getLocale: () => AppLocale
) {
  let pending: { id: string; abort: AbortController } | null = null
  const trusted = (event: IpcMainInvokeEvent) => {
    const window = getWindow()
    if (!window || window.isDestroyed() || event.sender !== window.webContents ||
      event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted repository request')
    return window
  }
  ipc.handle(WORKSPACE_LINK_CHANNELS.open, async (event, request: WorkspaceLinkOpenRequest) => {
    const window = trusted(event)
    repositoryCloneAddress(request)
    pending?.abort.abort()
    const operation = { id: request.id, abort: new AbortController() }
    pending = operation
    const cancelOnClose = () => operation.abort.abort()
    window.once('closed', cancelOnClose)
    try {
      const selection = await dialog.showOpenDialog(window, {
        title: translate(getLocale(), 'links.chooseParent'), properties: ['openDirectory', 'createDirectory']
      })
      if (selection.canceled || !selection.filePaths[0] || operation.abort.signal.aborted) return null
      const cloned = await cloneRepository(request, selection.filePaths[0], operation.abort.signal)
      operation.abort.signal.throwIfAborted()
      const result = await service.openRecentEntry({ kind: 'workspace', rootPath: cloned.rootPath,
        mainFilePath: cloned.mainFilePath, label: basename(cloned.rootPath), updatedAt: Date.now() })
      operation.abort.signal.throwIfAborted()
      if (!result) throw new Error('The cloned workspace could not be opened')
      if (cloned.activeFilePath && !result.workspace.files[cloned.activeFilePath]) {
        const file = await service.readWorkspaceTextFile({ rootPath: cloned.rootPath, path: cloned.activeFilePath })
        if (!file) throw new Error('The linked file is not editable text')
        result.workspace.files[file.path] = file
      }
      return { result, main: cloned.main, file: cloned.file, view: cloned.view }
    } catch (error) {
      if (operation.abort.signal.aborted) return null
      throw error
    } finally {
      window.removeListener('closed', cancelOnClose)
      if (pending === operation) pending = null
    }
  })
  ipc.handle(WORKSPACE_LINK_CHANNELS.cancel, (event, id: unknown) => {
    trusted(event)
    if (pending && pending.id === id) pending.abort.abort()
  })
  ipc.handle(WORKSPACE_LINK_CHANNELS.view, (event, view: unknown) => {
    trusted(event)
    if (view !== 'document' && view !== 'split' && view !== 'slides') return
    event.sender.send(APPLICATION_MENU_CHANNELS.setSplitView, view === 'split')
    event.sender.send(APPLICATION_MENU_CHANNELS.setSlidesMode, view === 'slides')
  })
}
