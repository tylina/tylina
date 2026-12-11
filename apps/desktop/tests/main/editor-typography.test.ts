import { describe, expect, test, vi } from 'vitest'

import {
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  EDITOR_SETTINGS_CHANNELS,
  type EditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'
import { registerEditorTypographySettings } from '../../src/main/editor-typography'

describe('desktop editor typography IPC', () => {
  test('validates updates and broadcasts valid state acknowledgements', () => {
    const handlers = new Map<string, (_event: unknown, value: unknown) => void>()
    const send = vi.fn()
    registerEditorTypographySettings({
      ipcMain: {
        handle(channel: string, handler: (_event: unknown, value: unknown) => void) {
          handlers.set(channel, handler)
        }
      } as never,
      getEditorWindow: () => ({ webContents: { send } }) as never
    })

    const update = handlers.get(EDITOR_SETTINGS_CHANNELS.updateTypographyPreferences)
    expect(update).toBeDefined()
    const next: EditorTypographyPreferences = {
      sourceFontFamily: 'Cascadia Mono, monospace',
      terminalFontFamily: 'MesloLGS Nerd Font Mono, monospace',
      sourceFontSize: 18,
      aiFontSize: 17,
      uiScale: 1.25
    }
    update?.({}, DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES)
    update?.({}, next)
    update?.({}, next)
    update?.({}, {
      ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
      sourceFontSize: 100
    })

    expect(send).toHaveBeenCalledTimes(3)
    expect(send).toHaveBeenNthCalledWith(1,
      EDITOR_SETTINGS_CHANNELS.setTypographyPreferences,
      DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES
    )
    expect(send).toHaveBeenNthCalledWith(2,
      EDITOR_SETTINGS_CHANNELS.setTypographyPreferences,
      next
    )
    expect(send).toHaveBeenNthCalledWith(3,
      EDITOR_SETTINGS_CHANNELS.setTypographyPreferences,
      next
    )
  })
})
