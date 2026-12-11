import type { BrowserWindow, IpcMain } from 'electron'

import {
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  EDITOR_SETTINGS_CHANNELS,
  normalizeEditorTypographyPreferences,
  type EditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'

export function registerEditorTypographySettings({
  ipcMain,
  getEditorWindow
}: {
  ipcMain: Pick<IpcMain, 'handle'>
  getEditorWindow(): Pick<BrowserWindow, 'webContents'> | null
}): void {
  let current = { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
  ipcMain.handle(
    EDITOR_SETTINGS_CHANNELS.updateTypographyPreferences,
    (_event, value: unknown) => {
      const next = normalizeEditorTypographyPreferences(value)
      if (!next) return
      if (!samePreferences(current, next)) current = next
      getEditorWindow()?.webContents.send(
        EDITOR_SETTINGS_CHANNELS.setTypographyPreferences,
        next
      )
    }
  )
}

function samePreferences(
  left: EditorTypographyPreferences,
  right: EditorTypographyPreferences
): boolean {
  return left.uiScale === right.uiScale &&
    left.sourceFontFamily === right.sourceFontFamily &&
    left.terminalFontFamily === right.terminalFontFamily &&
    left.sourceFontSize === right.sourceFontSize &&
    left.aiFontSize === right.aiFontSize
}
