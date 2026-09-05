import { net, type BrowserWindow, type IpcMain } from 'electron'

import {
  APPLICATION_UPDATE_CHANNELS,
  APPLICATION_UPDATE_MANIFEST_URL
} from '@tylina/editor-host/application-update'
import { registerApplicationUpdateIpc } from './ipc'
import { createApplicationUpdatePreferenceStore } from './preferences'
import {
  createApplicationUpdateService,
  readApplicationUpdateManifestResponse
} from './service'

const BACKGROUND_CHECK_DELAY_MS = 3_000
const UPDATE_CHECK_TIMEOUT_MS = 4_000

export interface ApplicationUpdateRuntime {
  attachWindow(window: BrowserWindow): void
  dispose(): void
}

export function createApplicationUpdateRuntime({
  ipcMain,
  currentVersion,
  preferencesFilePath,
  manifestUrl = APPLICATION_UPDATE_MANIFEST_URL,
  backgroundCheckDelayMs = BACKGROUND_CHECK_DELAY_MS,
  loadManifest = () => loadOfficialApplicationUpdateManifest(manifestUrl)
}: {
  ipcMain: Pick<IpcMain, 'handle'>
  currentVersion: string
  preferencesFilePath: string
  manifestUrl?: string
  backgroundCheckDelayMs?: number
  loadManifest?(): Promise<unknown>
}): ApplicationUpdateRuntime {
  const service = createApplicationUpdateService({
    currentVersion,
    preferences: createApplicationUpdatePreferenceStore({
      filePath: preferencesFilePath
    }),
    loadManifest
  })
  registerApplicationUpdateIpc(ipcMain, service)

  let scheduled = false
  let disposed = false
  let timeout: ReturnType<typeof setTimeout> | null = null

  return {
    attachWindow(window) {
      if (scheduled || disposed) return
      scheduled = true
      window.webContents.once('did-finish-load', () => {
        if (disposed || window.isDestroyed()) return
        timeout = setTimeout(() => {
          timeout = null
          void service.checkAutomatically().then((release) => {
            if (!release || disposed || window.isDestroyed()) return
            window.webContents.send(
              APPLICATION_UPDATE_CHANNELS.available,
              release
            )
          })
        }, backgroundCheckDelayMs)
      })
    },
    dispose() {
      disposed = true
      if (timeout) clearTimeout(timeout)
      timeout = null
    }
  }
}

async function loadOfficialApplicationUpdateManifest(
  manifestUrl: string
): Promise<unknown> {
  const controller = new AbortController()
  const timeout = setTimeout(
    () => controller.abort(),
    UPDATE_CHECK_TIMEOUT_MS
  )
  try {
    const response = await net.fetch(manifestUrl, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-cache',
      headers: { accept: 'application/json' },
      signal: controller.signal
    })
    return await readApplicationUpdateManifestResponse(response)
  } finally {
    clearTimeout(timeout)
  }
}
