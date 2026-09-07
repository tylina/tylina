import { app, BrowserWindow, ipcMain } from 'electron'
import { createEngineOperations, ENGINE_OPERATION_CHANNELS } from '@tylina/editor-host/engine-operations'

export function createDesktopEngineOperations() {
  const operations = createEngineOperations()
  ipcMain.handle(ENGINE_OPERATION_CHANNELS.snapshot, () => operations.api.getSnapshot())
  ipcMain.on(ENGINE_OPERATION_CHANNELS.cancel, (_event, id: unknown) => {
    if (typeof id === 'number' && Number.isSafeInteger(id)) operations.api.cancel(id)
  })
  operations.api.subscribe(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send(ENGINE_OPERATION_CHANNELS.changed, operations.api.getSnapshot())
    }
  })
  app.once('will-quit', () => operations.dispose())
  return operations
}
