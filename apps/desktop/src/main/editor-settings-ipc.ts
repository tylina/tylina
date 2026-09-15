import type { IpcMain } from 'electron'

import {
  EDITOR_SETTINGS_CHANNELS,
  normalizeAutomaticPreambleEntry,
  normalizeColorThemePreference,
  normalizeDocumentBlockControlMode,
  normalizeDocumentEnterBehavior,
  normalizeExternalEditAnimationMode,
  normalizeMathConversionPreference,
  normalizeSmoothCaretAnimation,
  normalizeWhitespaceHintDisplay,
  type ColorThemePreference,
  type DocumentBlockControlMode,
  type DocumentEnterBehavior,
  type ExternalEditAnimationMode,
  type MathConversionPreference,
  type WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import {
  normalizeLocalePreference,
  type LocalePreference
} from '@tylina/editor-host/locale'

interface EditorSettingsIpcState {
  whitespaceHintDisplay: WhitespaceHintDisplay
  colorTheme: ColorThemePreference
  localePreference: LocalePreference
  mathConversion: MathConversionPreference
  documentBlockControlMode: DocumentBlockControlMode
  documentEnterBehavior: DocumentEnterBehavior
  smoothCaretAnimationEnabled: boolean
  automaticPreambleEntryEnabled: boolean
  externalEditAnimationMode: ExternalEditAnimationMode
}

type EditorSettingsIpcWriters = {
  [Key in keyof EditorSettingsIpcState]: (value: EditorSettingsIpcState[Key]) => void
}

export function registerEditorSettingsIpc({
  ipcMain,
  read,
  write
}: {
  ipcMain: IpcMain
  read(): EditorSettingsIpcState
  write: EditorSettingsIpcWriters
}): void {
  registerSetting(ipcMain, read, write, 'whitespaceHintDisplay',
    EDITOR_SETTINGS_CHANNELS.updateWhitespaceHintDisplay,
    normalizeWhitespaceHintDisplay)
  registerSetting(ipcMain, read, write, 'colorTheme',
    EDITOR_SETTINGS_CHANNELS.updateColorTheme,
    normalizeColorThemePreference)
  registerSetting(ipcMain, read, write, 'localePreference',
    EDITOR_SETTINGS_CHANNELS.updateLocale,
    normalizeLocalePreference)
  registerSetting(ipcMain, read, write, 'mathConversion',
    EDITOR_SETTINGS_CHANNELS.updateMathConversion,
    normalizeMathConversionPreference)
  registerSetting(ipcMain, read, write, 'documentBlockControlMode',
    EDITOR_SETTINGS_CHANNELS.updateDocumentBlockControlMode,
    normalizeDocumentBlockControlMode)
  registerSetting(ipcMain, read, write, 'documentEnterBehavior',
    EDITOR_SETTINGS_CHANNELS.updateDocumentEnterBehavior,
    normalizeDocumentEnterBehavior)
  registerSetting(ipcMain, read, write, 'smoothCaretAnimationEnabled',
    EDITOR_SETTINGS_CHANNELS.updateSmoothCaretAnimation,
    normalizeSmoothCaretAnimation)
  registerSetting(ipcMain, read, write, 'automaticPreambleEntryEnabled',
    EDITOR_SETTINGS_CHANNELS.updateAutomaticPreambleEntry,
    normalizeAutomaticPreambleEntry)
  registerSetting(ipcMain, read, write, 'externalEditAnimationMode',
    EDITOR_SETTINGS_CHANNELS.updateExternalEditAnimationMode,
    normalizeExternalEditAnimationMode)
}

function registerSetting<Key extends keyof EditorSettingsIpcState>(
  ipcMain: IpcMain,
  read: () => EditorSettingsIpcState,
  write: EditorSettingsIpcWriters,
  key: Key,
  channel: string,
  normalize: (value: unknown) => EditorSettingsIpcState[Key] | null
): void {
  ipcMain.handle(channel, (_event, value: unknown) => {
    const normalized = normalize(value)
    if (normalized !== null && normalized !== read()[key]) write[key](normalized)
  })
}
