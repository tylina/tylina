import { describe, expect, test, vi } from 'vitest'

import { DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES } from '@tylina/editor-host/editor-settings'
import { createBrowserSettings } from '../src/settings'

describe('browser editor settings', () => {
  test('publishes typography updates and includes the current snapshot', async () => {
    const settings = createBrowserSettings()
    const onChange = vi.fn()
    settings.api.onTypographyPreferencesChange(onChange)
    const onSnapshotChange = vi.fn()
    settings.subscribe(onSnapshotChange)
    const preferences = {
      sourceFontFamily: 'Cascadia Mono, monospace',
      terminalFontFamily: 'MesloLGS Nerd Font Mono, monospace',
      sourceFontSize: 17,
      aiFontSize: 15,
      uiScale: 1.25
    }

    await settings.api.updateTypographyPreferences(preferences)
    await settings.api.updateTypographyPreferences(preferences)

    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenNthCalledWith(1, preferences)
    expect(onChange).toHaveBeenNthCalledWith(2, preferences)
    expect(onSnapshotChange).toHaveBeenCalledOnce()
    expect(settings.getState().typography).toEqual(preferences)
    settings.dispose()
  })

  test('acknowledges same-as-default updates and rejects invalid updates', async () => {
    const settings = createBrowserSettings()
    const onChange = vi.fn()
    const onSnapshotChange = vi.fn()
    settings.api.onTypographyPreferencesChange(onChange)
    settings.subscribe(onSnapshotChange)
    expect(settings.getState().typography).toEqual(
      DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES
    )
    await settings.api.updateTypographyPreferences(
      DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES
    )
    expect(onChange).toHaveBeenCalledWith(DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES)
    expect(onSnapshotChange).not.toHaveBeenCalled()
    await expect(settings.api.updateTypographyPreferences({
      ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
      sourceFontSize: 100
    })).rejects.toThrow('Invalid editor typography preferences')
    await expect(settings.api.updateTypographyPreferences({
      ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
      uiScale: 1.51
    })).rejects.toThrow('Invalid editor typography preferences')
    settings.dispose()
  })

  test('defaults automatic Preamble entry off and publishes explicit changes', async () => {
    const settings = createBrowserSettings()
    const onChange = vi.fn()
    settings.api.onAutomaticPreambleEntryChange(onChange)

    expect(settings.getState().automaticPreambleEntry).toBe(false)
    await settings.api.updateAutomaticPreambleEntry(true)

    expect(settings.getState().automaticPreambleEntry).toBe(true)
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(true)
    settings.dispose()
  })
})
