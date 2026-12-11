// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest'

import {
  createInitialWhitespaceHintDisplayState,
  createInitialDocumentBlockControlMode,
  createInitialDocumentEnterBehavior,
  createInitialColorThemePreference,
  createInitialLocalePreference,
  createInitialMathConversionPreference,
  createInitialSmoothCaretAnimationEnabled,
  createInitialAutomaticPreambleEntryEnabled,
  createInitialExternalEditAnimationMode,
  createInitialWorkspaceSidebarCollapsedState,
  persistWhitespaceHintDisplayState,
  persistDocumentBlockControlMode,
  persistDocumentEnterBehavior,
  persistColorThemePreference,
  persistLocalePreference,
  persistMathConversionPreference,
  persistSmoothCaretAnimationEnabled,
  persistAutomaticPreambleEntryEnabled,
  persistExternalEditAnimationMode,
  COLOR_THEME_STORAGE_KEY,
  DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY,
  DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  MATH_CONVERSION_STORAGE_KEY,
  SMOOTH_CARET_ANIMATION_STORAGE_KEY,
  AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY,
  EXTERNAL_EDIT_ANIMATION_STORAGE_KEY,
  persistWorkspaceSidebarCollapsedState,
  WHITESPACE_HINT_DISPLAY_STORAGE_KEY,
  WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY
} from '../../src/app/preferences'
import {
  createInitialEditorTypographyPreferences,
  EDITOR_TYPOGRAPHY_STORAGE_KEY,
  persistEditorTypographyPreferences,
  scaleSourceEditorLineHeight
} from '../../src/app/typography'
import { DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES } from '@tylina/editor-host/editor-settings'

describe('app preferences', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  test('defaults the workspace sidebar to collapsed', () => {
    expect(createInitialWorkspaceSidebarCollapsedState()).toBe(true)
  })

  test('persists bounded Source and Agent typography independently of documents', () => {
    expect(createInitialEditorTypographyPreferences()).toEqual(
      DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES
    )
    const preferences = {
      sourceFontFamily: 'Cascadia Mono, monospace',
      terminalFontFamily: 'MesloLGS Nerd Font Mono, monospace',
      sourceFontSize: 18,
      aiFontSize: 16,
      uiScale: 1
    }
    persistEditorTypographyPreferences(preferences)
    expect(JSON.parse(window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY)!))
      .toEqual(preferences)
    expect(createInitialEditorTypographyPreferences()).toEqual(preferences)

    window.localStorage.setItem(EDITOR_TYPOGRAPHY_STORAGE_KEY, '{invalid')
    expect(createInitialEditorTypographyPreferences()).toEqual(
      DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES
    )
  })

  test('upgrades stored typography without a UI scale when the preference is next saved', () => {
    const legacy = {
      sourceFontFamily: 'Cascadia Mono, monospace',
      sourceFontSize: 18,
      aiFontSize: 16
    }
    window.localStorage.setItem(EDITOR_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(legacy))

    const loaded = createInitialEditorTypographyPreferences()
    expect(loaded).toEqual({ ...legacy, uiScale: 1, terminalFontFamily: DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES.terminalFontFamily })

    const scaled = { ...loaded, uiScale: 1.25 }
    persistEditorTypographyPreferences(scaled)
    expect(JSON.parse(window.localStorage.getItem(EDITOR_TYPOGRAPHY_STORAGE_KEY)!))
      .toEqual(scaled)
    expect(createInitialEditorTypographyPreferences()).toEqual(scaled)
  })

  test('scales fixed Source line heights without changing the default geometry', () => {
    expect(scaleSourceEditorLineHeight(18, 13)).toBe(18)
    expect(scaleSourceEditorLineHeight(18, 26)).toBe(36)
  })

  test('persists the workspace sidebar collapsed state', () => {
    persistWorkspaceSidebarCollapsedState(false)

    expect(window.localStorage.getItem(WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe(
      'false'
    )
    expect(createInitialWorkspaceSidebarCollapsedState()).toBe(false)
  })

  test('defaults whitespace hints to symbols when storage is empty or invalid', () => {
    expect(createInitialWhitespaceHintDisplayState()).toBe('symbol')

    window.localStorage.setItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY, 'invalid')

    expect(createInitialWhitespaceHintDisplayState()).toBe('symbol')
  })

  test('persists the whitespace hint display mode', () => {
    persistWhitespaceHintDisplayState('color')

    expect(window.localStorage.getItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY)).toBe(
      'color'
    )
    expect(createInitialWhitespaceHintDisplayState()).toBe('color')
  })

  test('defaults block controls to off and persists alternate modes', () => {
    expect(createInitialDocumentBlockControlMode()).toBe('off')
    window.localStorage.setItem(DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY, 'invalid')
    expect(createInitialDocumentBlockControlMode()).toBe('off')

    persistDocumentBlockControlMode('hover-delayed')
    expect(window.localStorage.getItem(DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY))
      .toBe('hover-delayed')
    expect(createInitialDocumentBlockControlMode()).toBe('hover-delayed')

    persistDocumentBlockControlMode('off')
    expect(window.localStorage.getItem(DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY)).toBe('off')
    expect(createInitialDocumentBlockControlMode()).toBe('off')
  })

  test('defaults Document Enter to paragraph breaks and persists one newline', () => {
    expect(createInitialDocumentEnterBehavior()).toBe('paragraph-break')
    window.localStorage.setItem(DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY, 'invalid')
    expect(createInitialDocumentEnterBehavior()).toBe('paragraph-break')

    persistDocumentEnterBehavior('line-break')
    expect(window.localStorage.getItem(DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY))
      .toBe('line-break')
    expect(createInitialDocumentEnterBehavior()).toBe('line-break')
  })

  test('defaults and persists the color theme preference', () => {
    expect(createInitialColorThemePreference()).toBe('system')
    window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, 'invalid')
    expect(createInitialColorThemePreference()).toBe('system')

    persistColorThemePreference('dark')
    expect(createInitialColorThemePreference()).toBe('dark')
  })

  test('defaults and persists the locale preference', () => {
    expect(createInitialLocalePreference()).toBe('system')
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'invalid')
    expect(createInitialLocalePreference()).toBe('system')
    persistLocalePreference('zh-CN')
    expect(createInitialLocalePreference()).toBe('zh-CN')
  })

  test('defaults and persists the math conversion preference', () => {
    expect(createInitialMathConversionPreference()).toBe('native-typst')
    window.localStorage.setItem(MATH_CONVERSION_STORAGE_KEY, 'invalid')
    expect(createInitialMathConversionPreference()).toBe('native-typst')
    persistMathConversionPreference('mitex')
    expect(createInitialMathConversionPreference()).toBe('mitex')
  })

  test('defaults smooth caret animation on and persists the menu choice', () => {
    expect(createInitialSmoothCaretAnimationEnabled()).toBe(true)
    window.localStorage.setItem(SMOOTH_CARET_ANIMATION_STORAGE_KEY, 'invalid')
    expect(createInitialSmoothCaretAnimationEnabled()).toBe(true)

    persistSmoothCaretAnimationEnabled(false)
    expect(window.localStorage.getItem(SMOOTH_CARET_ANIMATION_STORAGE_KEY)).toBe('false')
    expect(createInitialSmoothCaretAnimationEnabled()).toBe(false)
  })

  test('defaults automatic Preamble entry off and persists an explicit opt-in', () => {
    expect(createInitialAutomaticPreambleEntryEnabled()).toBe(false)
    window.localStorage.setItem(AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY, 'invalid')
    expect(createInitialAutomaticPreambleEntryEnabled()).toBe(false)

    persistAutomaticPreambleEntryEnabled(true)
    expect(window.localStorage.getItem(AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY)).toBe('true')
    expect(createInitialAutomaticPreambleEntryEnabled()).toBe(true)
  })

  test('defaults external edits to adaptive typing and migrates old boolean choices', () => {
    expect(createInitialExternalEditAnimationMode()).toBe('adaptive')
    window.localStorage.setItem(EXTERNAL_EDIT_ANIMATION_STORAGE_KEY, 'invalid')
    expect(createInitialExternalEditAnimationMode()).toBe('adaptive')

    persistExternalEditAnimationMode('nodes')
    expect(window.localStorage.getItem(EXTERNAL_EDIT_ANIMATION_STORAGE_KEY)).toBe('nodes')
    expect(createInitialExternalEditAnimationMode()).toBe('nodes')

    window.localStorage.setItem(EXTERNAL_EDIT_ANIMATION_STORAGE_KEY, 'false')
    expect(createInitialExternalEditAnimationMode()).toBe('off')
  })
})
