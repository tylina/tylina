import type { BrowserWindow } from 'electron'

const BACKGROUND_CHECK_DELAY_MS = 4_000

export function createCoreSkillCollectionUpdateRuntime({
  checkForUpdate
}: {
  checkForUpdate(): Promise<boolean>
}) {
  let scheduled = false
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let attachedWindow: BrowserWindow | null = null
  return {
    attachWindow(window: BrowserWindow) {
      if (scheduled || disposed || attachedWindow) return
      attachedWindow = window
      window.once('closed', () => {
        if (attachedWindow === window) attachedWindow = null
      })
      window.webContents.once('did-finish-load', () => {
        if (attachedWindow !== window || disposed) return
        attachedWindow = null
        if (window.isDestroyed()) return
        scheduled = true
        timer = setTimeout(() => {
          timer = null
          void checkForUpdate().catch(() => undefined)
        }, BACKGROUND_CHECK_DELAY_MS)
      })
    },
    dispose() {
      disposed = true
      attachedWindow = null
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}
