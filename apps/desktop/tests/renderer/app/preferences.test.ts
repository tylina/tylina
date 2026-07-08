// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest'

import {
  createInitialWhitespaceHintDisplayState,
  createInitialWorkspaceSidebarCollapsedState,
  persistWhitespaceHintDisplayState,
  persistWorkspaceSidebarCollapsedState,
  WHITESPACE_HINT_DISPLAY_STORAGE_KEY,
  WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY
} from '../../../src/renderer/src/app/preferences'

describe('app preferences', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  test('defaults the workspace sidebar to collapsed', () => {
    expect(createInitialWorkspaceSidebarCollapsedState()).toBe(true)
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
})
