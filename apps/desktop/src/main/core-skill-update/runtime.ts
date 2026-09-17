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
  return {
    attachWindow(window: BrowserWindow) {
      if (scheduled || disposed) return
      scheduled = true
      window.webContents.once('did-finish-load', () => {
        if (disposed || window.isDestroyed()) return
        timer = setTimeout(() => {
          timer = null
          void checkForUpdate().catch(() => undefined)
        }, BACKGROUND_CHECK_DELAY_MS)
      })
    },
    dispose() {
      disposed = true
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}
