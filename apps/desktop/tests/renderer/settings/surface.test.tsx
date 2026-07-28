// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AppSettingsSurface } from '../../../src/renderer/src/settings/surface'
import {
  PREFERRED_WORKSPACE_AGENT_STORAGE_KEY
} from '../../../src/renderer/src/workspace-agent/preference'
import type { EditorSettingsApi } from '../../../src/shared/editor-settings'
import {
  createAgentApiFixture
} from '../workspace-agent/runtime-fixture'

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

  test('shows discovered Agents and changes the default for new sessions', async () => {
    const fixture = createSettingsApi()
    const agent = createAgentApiFixture()
    agent.api.listAgents = vi.fn(async () => ({
      defaultAgentId: 'bundled-codex',
      agents: [{
        id: 'bundled-codex',
        name: 'Codex',
        description: null,
        source: 'bundled' as const,
        launchHint: null
      }, {
        id: 'gemini',
        name: 'Gemini CLI',
        description: null,
        source: 'detected' as const,
        launchHint: 'gemini --acp'
      }]
    }))
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <AppSettingsSurface api={fixture.api} agentApi={agent.api} />
    ))
    await act(async () => fixture.show())
    act(() => findButton(container, 'Agent & AI').click())

    await vi.waitFor(() => {
      expect(container.querySelector(
        '[data-agent-id="gemini"]'
      )).not.toBeNull()
    })
    expect(agent.api.listAgents).toHaveBeenCalledOnce()
    expect(container.textContent).toContain('gemini --acp')

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-agent-id="gemini"]'
      )?.click()
    })
    expect(container.querySelector(
      '[data-agent-id="gemini"]'
    )?.getAttribute('aria-checked')).toBe('true')
    expect(window.localStorage.getItem(
      PREFERRED_WORKSPACE_AGENT_STORAGE_KEY
    )).toBe('gemini')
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
