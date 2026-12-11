import { describe, expect, test } from 'vitest'

import {
  DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED,
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  MAX_EDITOR_TYPOGRAPHY_FONT_SIZE,
  MIN_EDITOR_TYPOGRAPHY_FONT_SIZE,
  normalizeAutomaticPreambleEntry,
  normalizeEditorTypographyPreferences
} from '../src/editor-settings'

describe('automatic Preamble entry preference', () => {
  test('defaults off and accepts only explicit boolean values', () => {
    expect(DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED).toBe(false)
    expect(normalizeAutomaticPreambleEntry(true)).toBe(true)
    expect(normalizeAutomaticPreambleEntry(false)).toBe(false)
    expect(normalizeAutomaticPreambleEntry('true')).toBeNull()
  })
})

describe('editor typography preferences', () => {
  test('keeps the current source and Agent font defaults', () => {
    expect(DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES).toMatchObject({
      sourceFontSize: 13,
      aiFontSize: 11,
      uiScale: 1
    })
  })

  test('accepts a custom family and rounds bounded text sizes', () => {
    expect(normalizeEditorTypographyPreferences({
      sourceFontFamily: ' Cascadia Mono, monospace ',
      terminalFontFamily: ' MesloLGS Nerd Font Mono, monospace ',
      sourceFontSize: 16.4,
      aiFontSize: 15.6
    })).toEqual({
      sourceFontFamily: 'Cascadia Mono, monospace',
      terminalFontFamily: 'MesloLGS Nerd Font Mono, monospace',
      sourceFontSize: 16,
      aiFontSize: 16,
      uiScale: 1
    })
  })

  test('migrates stored preferences without a UI scale to the 100% default', () => {
    expect(normalizeEditorTypographyPreferences({
      sourceFontFamily: 'Cascadia Mono, monospace',
      sourceFontSize: 18,
      aiFontSize: 17
    })).toEqual({
      sourceFontFamily: 'Cascadia Mono, monospace',
      terminalFontFamily: '"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, monospace',
      sourceFontSize: 18,
      aiFontSize: 17,
      uiScale: 1
    })
  })

  test('rejects invalid families and sizes outside the supported range', () => {
    const valid = { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      sourceFontFamily: '  '
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      sourceFontFamily: 'a'.repeat(257)
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      terminalFontFamily: '  '
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      terminalFontFamily: 'a'.repeat(257)
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      sourceFontSize: MIN_EDITOR_TYPOGRAPHY_FONT_SIZE - 1
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      aiFontSize: MAX_EDITOR_TYPOGRAPHY_FONT_SIZE + 1
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      sourceFontSize: Number.NaN
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      uiScale: 0.99
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      uiScale: 1.51
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      uiScale: Number.NaN
    })).toBeNull()
    expect(normalizeEditorTypographyPreferences({
      ...valid,
      uiScale: 1.5
    })).toMatchObject({ uiScale: 1.5 })
  })
})
