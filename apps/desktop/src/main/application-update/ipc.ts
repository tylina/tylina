import type { IpcMain } from 'electron'

import {
  APPLICATION_UPDATE_CHANNELS,
  normalizeReleaseVersion
} from '@tylina/editor-host/application-update'
import type { ApplicationUpdateService } from './service'

export function registerApplicationUpdateIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: ApplicationUpdateService
): void {
  ipcMain.handle(
    APPLICATION_UPDATE_CHANNELS.check,
    () => service.checkManually()
  )
  ipcMain.handle(
    APPLICATION_UPDATE_CHANNELS.skip,
    (_event, value: unknown) => {
      const version = normalizeReleaseVersion(value)
      if (!version) throw new Error('Invalid application update version')
      return service.skip(version)
    }
  )
}
