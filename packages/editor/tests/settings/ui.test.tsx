// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AppSettingsModal,
  type AppSettingsUpdate,
  type AppSettingsValues
} from '../../src/settings/ui'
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
    expect(text(container)).toContain('Interface text size')
    expect(text(container)).not.toContain('Smooth caret animation')

    await act(async () => {
      findButton(container, 'Editing & Input').click()
    })
    expect(text(container)).toContain('Smooth caret animation')
    expect(text(container)).toContain('Source font family')
    expect(text(container)).toContain('Agent message and prompt size')

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[role="switch"]')?.click()
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'smooth-caret',
      value: false
    })
  })

  test('updates source family and source/Agent text sizes from Editing settings', async () => {
    const { container, onUpdate } = renderSettings()
    await act(async () => findButton(container, 'Editing & Input').click())

    const family = container.querySelector<HTMLInputElement>(
      'input[aria-label="Source font family"]'
    )
    expect(family?.value).toBe(values.sourceFontFamily)
    await act(async () => {
      setInputValue(family, 'Cascadia Mono, monospace')
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'source-font-family',
      value: 'Cascadia Mono, monospace'
    })

    const sourceSize = container.querySelector<HTMLInputElement>(
      'input[aria-label="Source font size"]'
    )
    await act(async () => setInputValue(sourceSize, '16'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'source-font-size', value: 16 })

    const aiSize = container.querySelector<HTMLInputElement>(
      'input[aria-label="Agent message and prompt size"]'
    )
    await act(async () => setInputValue(aiSize, '15'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'ai-font-size', value: 15 })
  })

  test('updates interface text scale from the General settings category', async () => {
    const { container, onUpdate } = renderSettings()
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Interface text size"]'
    )
    expect(select?.value).toBe('1')
    expect([...select!.options].map((option) => option.value)).toEqual([
      '1', '1.1', '1.25', '1.5'
    ])

    await act(async () => setSelectValue(select, '1.25'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'ui-scale', value: 1.25 })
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

function setInputValue(input: HTMLInputElement | null, value: string): void {
  if (!input) throw new Error('Expected settings input')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function setSelectValue(select: HTMLSelectElement | null, value: string): void {
  if (!select) throw new Error('Expected settings select')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value'
  )?.set
  setter?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function text(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/g, ' ') ?? ''
}

const values: AppSettingsValues = {
  uiScale: 1,
  colorTheme: 'system',
  locale: 'system',
  whitespaceHintDisplay: 'symbol',
  documentBlockControlMode: 'off',
  documentEnterBehavior: 'paragraph-break',
  smoothCaretAnimationEnabled: true,
  automaticPreambleEntryEnabled: false,
  externalEditAnimationMode: 'adaptive',
  mathConversion: 'native-typst',
  sourceFontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
  sourceFontSize: 13,
  aiFontSize: 11
}
