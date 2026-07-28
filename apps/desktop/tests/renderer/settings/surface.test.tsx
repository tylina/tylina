// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AppSettingsSurface } from '../../../src/renderer/src/settings/surface'
import type { EditorSettingsApi } from '../../../src/shared/editor-settings'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('AppSettingsSurface', () => {
  test('opens from the native menu bridge and forwards changes', async () => {
    const fixture = createSettingsApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(<AppSettingsSurface api={fixture.api} />))
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => fixture.show())
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()

    await act(async () => {
      findButton(container, 'Dark').click()
    })
    expect(fixture.api.updateColorTheme).toHaveBeenLastCalledWith('dark')

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.appSettingsClose')?.click()
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })
})

function createSettingsApi(): {
  api: EditorSettingsApi
  show(): void
} {
  let showHandler = (): void => undefined
  const noChange = (): (() => void) => () => undefined
  const api: EditorSettingsApi = {
    onShowSettings(handler) {
      showHandler = handler
      return () => {
        showHandler = () => undefined
      }
    },
    updateWhitespaceHintDisplay: vi.fn(async () => undefined),
    onWhitespaceHintDisplayChange: noChange,
    updateColorTheme: vi.fn(async () => undefined),
    onColorThemeChange: noChange,
    updateLocale: vi.fn(async () => undefined),
    onLocaleChange: noChange,
    updateMathConversion: vi.fn(async () => undefined),
    onMathConversionChange: noChange,
    updateDocumentBlockControlMode: vi.fn(async () => undefined),
    onDocumentBlockControlModeChange: noChange,
    updateDocumentEnterBehavior: vi.fn(async () => undefined),
    onDocumentEnterBehaviorChange: noChange,
    updateSmoothCaretAnimation: vi.fn(async () => undefined),
    onSmoothCaretAnimationChange: noChange,
    updateExternalEditAnimationMode: vi.fn(async () => undefined),
    onExternalEditAnimationModeChange: noChange
  }
  return { api, show: () => showHandler() }
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}
