// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  applyColorTheme,
  resolveColorTheme
} from '../../../../../packages/editor/src/app/color-theme-model'

describe('color theme', () => {
  test('resolves explicit and system preferences', () => {
    expect(resolveColorTheme('light', true)).toBe('light')
    expect(resolveColorTheme('dark', false)).toBe('dark')
    expect(resolveColorTheme('system', true)).toBe('dark')
    expect(resolveColorTheme('system', false)).toBe('light')
  })

  test('applies the resolved theme before surfaces render', () => {
    applyColorTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })
})
