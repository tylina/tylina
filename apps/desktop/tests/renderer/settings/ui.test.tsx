// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AppSettingsModal,
  type AppSettingsUpdate,
  type AppSettingsValues
} from '../../../../../packages/editor/src/settings/ui'
import {
  WORKSPACE_AGENT_SKILL_IDS
} from '@tylina/editor-host/workspace-agent-skills'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('AppSettingsModal', () => {
  test('navigates settings and sends typed immediate updates', async () => {
    const { container, onUpdate } = renderSettings()

    expect(text(container)).toContain('Appearance')
    expect(text(container)).toContain('Language')
    expect(text(container)).not.toContain('Smooth caret animation')

    await act(async () => {
      findButton(container, 'Editing & Input').click()
    })
    expect(text(container)).toContain('Smooth caret animation')

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[role="switch"]')?.click()
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'smooth-caret',
      value: false
    })
  })

  test('searches across categories and clears search before closing', async () => {
    const onClose = vi.fn()
    const { container } = renderSettings({ onClose })
    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]'
    )
    expect(search).not.toBeNull()

    await act(async () => {
      if (!search) return
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(search, 'agent connection')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(text(container)).toContain('Available Agents')
    expect(text(container)).toContain(
      'Agent discovery is unavailable in this build.'
    )
    expect(text(container)).not.toContain('Appearance')

    await act(async () => {
      container.querySelector('.appSettingsOverlay')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    expect(search?.value).toBe('')
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => {
      container.querySelector('.appSettingsOverlay')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('keeps update failures visible without closing the modal', async () => {
    const onUpdate = vi.fn(async () => {
      throw new Error('disk unavailable')
    })
    const { container } = renderSettings({ onUpdate })

    await act(async () => {
      findButton(container, 'Dark').click()
    })

    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain('disk unavailable')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
  })

  test('makes built-in Skills discoverable from integration settings', async () => {
    const { container } = renderSettings()

    await act(async () => {
      findButton(container, 'MCP & Skills').click()
    })

    expect(text(container)).toContain('Built-in Skills')
    expect(text(container)).toContain('Tylina document tools')
    expect(text(container)).toContain('Typst diagnostics')
    expect(text(container)).toContain('Create slides quickly')
    expect(text(container)).toContain('Create complex slides')
    expect(text(container)).toContain('Build a diagram')
    expect(container.querySelectorAll('[data-settings-built-in-skill]'))
      .toHaveLength(WORKSPACE_AGENT_SKILL_IDS.length)
  })
})

function renderSettings({
  onUpdate = vi.fn(async (_update: AppSettingsUpdate) => undefined),
  onClose = vi.fn(() => undefined)
}: {
  onUpdate?: (update: AppSettingsUpdate) => Promise<void>
  onClose?: () => void
} = {}): {
  container: HTMLDivElement
  onUpdate: (update: AppSettingsUpdate) => Promise<void>
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => root.render(
    <AppSettingsModal
      values={values}
      onUpdate={onUpdate}
      onClose={onClose}
    />
  ))
  return { container, onUpdate }
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}

function text(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/g, ' ') ?? ''
}

const values: AppSettingsValues = {
  colorTheme: 'system',
  locale: 'system',
  whitespaceHintDisplay: 'symbol',
  documentBlockControlMode: 'off',
  documentEnterBehavior: 'paragraph-break',
  smoothCaretAnimationEnabled: true,
  externalEditAnimationMode: 'adaptive',
  mathConversion: 'native-typst'
}
