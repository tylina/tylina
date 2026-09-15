import { describe, expect, test, vi } from 'vitest'

import {
  EDITOR_SETTINGS_CHANNELS,
  type ColorThemePreference,
  type DocumentBlockControlMode,
  type DocumentEnterBehavior,
  type ExternalEditAnimationMode,
  type MathConversionPreference,
  type WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import type { LocalePreference } from '@tylina/editor-host/locale'
import { registerEditorSettingsIpc } from '../../src/main/editor-settings-ipc'

describe('desktop editor settings IPC', () => {
  test('accepts only boolean automatic Preamble entry updates and deduplicates state', () => {
    const handlers = new Map<string, (_event: unknown, value: unknown) => void>()
    const setAutomaticPreambleEntry = vi.fn((enabled: boolean) => {
      state.automaticPreambleEntryEnabled = enabled
    })
    const state = {
      whitespaceHintDisplay: 'symbol' as WhitespaceHintDisplay,
      colorTheme: 'system' as ColorThemePreference,
      localePreference: 'system' as LocalePreference,
      mathConversion: 'native-typst' as MathConversionPreference,
      documentBlockControlMode: 'off' as DocumentBlockControlMode,
      documentEnterBehavior: 'paragraph-break' as DocumentEnterBehavior,
      smoothCaretAnimationEnabled: true,
      automaticPreambleEntryEnabled: false,
      externalEditAnimationMode: 'adaptive' as ExternalEditAnimationMode
    }
    registerEditorSettingsIpc({
      ipcMain: {
        handle(channel: string, handler: (_event: unknown, value: unknown) => void) {
          handlers.set(channel, handler)
        }
      } as never,
      read: () => state,
      write: {
        whitespaceHintDisplay: vi.fn(),
        colorTheme: vi.fn(),
        localePreference: vi.fn(),
        mathConversion: vi.fn(),
        documentBlockControlMode: vi.fn(),
        documentEnterBehavior: vi.fn(),
        smoothCaretAnimationEnabled: vi.fn(),
        automaticPreambleEntryEnabled: setAutomaticPreambleEntry,
        externalEditAnimationMode: vi.fn()
      }
    })

    const update = handlers.get(EDITOR_SETTINGS_CHANNELS.updateAutomaticPreambleEntry)
    expect(update).toBeDefined()
    update?.({}, 'true')
    update?.({}, false)
    update?.({}, true)
    update?.({}, true)

    expect(setAutomaticPreambleEntry).toHaveBeenCalledOnce()
    expect(setAutomaticPreambleEntry).toHaveBeenCalledWith(true)
  })
})
