// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createDeferred } from '../test-support/deferred'
import { createInitialEditorTypographyPreferences } from '../../src/app/typography'
import { AppSettingsSurface } from '../../src/settings/surface'
import {
  PREFERRED_WORKSPACE_AGENT_STORAGE_KEY
} from '../../src/workspace-agent/preference'
import type {
  EditorSettingsApi,
  EditorSettingsSection
} from '@tylina/editor-host/editor-settings'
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

  test('opens the requested settings category directly', async () => {
    const fixture = createSettingsApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(<AppSettingsSurface api={fixture.api} />))
    await act(async () => fixture.show('agent'))

    expect(container.querySelector(
      '[data-settings-category="agent"]'
    )?.getAttribute('data-active')).toBe('true')
    expect(container.querySelector(
      '[data-settings-category="general"]'
    )?.getAttribute('data-active')).toBeNull()
  })

  test('keeps automatic Preamble entry off by default and forwards an explicit opt-in', async () => {
    const fixture = createSettingsApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(<AppSettingsSurface api={fixture.api} />))
    await act(async () => fixture.show('editing'))

    const automatic = container.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Automatically enter Preamble"]'
    )
    expect(automatic?.getAttribute('aria-checked')).toBe('false')
    await act(async () => automatic?.click())
    expect(fixture.api.updateAutomaticPreambleEntry).toHaveBeenCalledWith(true)
  })

  test('routes the interface text size choice through persisted typography settings', async () => {
    const fixture = createSettingsApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(<AppSettingsSurface api={fixture.api} />))
    await act(async () => fixture.show('general'))

    const scale = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Interface text size"]'
    )
    expect(scale?.value).toBe('1')
    await act(async () => setSelectValue(scale, '1.25'))
    expect(fixture.api.updateTypographyPreferences).toHaveBeenCalledWith({
      sourceFontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
      terminalFontFamily: '"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, monospace',
      sourceFontSize: 13,
      aiFontSize: 11,
      uiScale: 1.25
    })
  })

  test.each([
    ['editing', 'source-font-family', 'sourceFontFamily'],
    ['terminal', 'terminal-font-family', 'terminalFontFamily']
  ] as const)('keeps %s font edits while a host update is pending', async (section, id, key) => {
    const { container, save, show } = await openFontSettings(section)
    const first = createDeferred<void>()
    save.mockImplementationOnce(() => first.promise)
    const field = () => container.querySelector<HTMLInputElement>(`[data-settings-item="${id}"] input`)!
    const input = field()
    try {
      input.focus()
      await act(async () => setControlValue(input, 'y'))
      expect(input.disabled).toBe(false)
      expect(document.activeElement).toBe(input)
      await act(async () => setControlValue(input, 'yz'))
      expect(input.value).toBe('yz')
      expect(save).toHaveBeenCalledTimes(1)
      expect(save.mock.calls[0][0][key]).toBe('y')
      await act(async () => container.querySelector<HTMLButtonElement>('.appSettingsClose')!.click())
      expect(container.querySelector('[role="dialog"]')).toBeNull()
    } finally {
      await act(async () => first.resolve())
    }
    expect(save.mock.calls.at(-1)?.[0][key]).toBe('yz')
    await act(async () => show(section))
    expect(field().value).toBe('yz')
  })

  test('keeps a failed font draft for retry without persisting a rejected prefix', async () => {
    const { container, save } = await openFontSettings('terminal')
    const first = createDeferred<void>()
    save.mockImplementationOnce(async () => {
      await first.promise
      throw new Error('first failure')
    }).mockRejectedValueOnce(new Error('latest failure'))
    const original = createInitialEditorTypographyPreferences()
    const input = container.querySelector<HTMLInputElement>(
      '[data-settings-item="terminal-font-family"] input'
    )!
    input.focus()
    await act(async () => setControlValue(input, 'y'))
    await act(async () => setControlValue(input, 'yz'))
    await act(async () => first.resolve())

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('latest failure')
    expect(createInitialEditorTypographyPreferences()).toEqual(original)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('yz')
    await act(async () => input.blur())
    expect(save.mock.calls.map(([value]) => value.terminalFontFamily)).toEqual(['y', 'yz', 'yz'])
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(createInitialEditorTypographyPreferences()).toEqual({ ...original, terminalFontFamily: 'yz' })
  })

  test('a later scale save also confirms pending font edits', async () => {
    const { container, save } = await openFontSettings('terminal')
    const first = createDeferred<void>()
    save.mockImplementationOnce(async () => {
      await first.promise
      throw new Error('superseded font save')
    })
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Terminal font family"]')
    await act(async () => setControlValue(input, 'Hack'))
    await act(async () => findButton(container, 'General').click())
    const scale = container.querySelector<HTMLSelectElement>('select[aria-label="Interface text size"]')
    await act(async () => setSelectValue(scale, '1.25'))
    await act(async () => first.resolve())
    expect(save.mock.calls.at(-1)?.[0]).toMatchObject({ uiScale: 1.25, terminalFontFamily: 'Hack' })
    expect(container.querySelector('[role="alert"]')).toBeNull()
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

  test('adds, tests, edits, and removes explicit ACP connections', async () => {
    const fixture = createSettingsApi()
    const agent = createAgentApiFixture()
    agent.api.listConfiguredAgents = vi.fn(async () => [{
      id: 'configured-old',
      name: 'Old Agent',
      command: '/missing/old-agent',
      args: [],
      available: false
    }])
    agent.api.saveConfiguredAgent = vi.fn(async (request) => ({
      ...request,
      id: request.id ?? 'configured-new',
      available: true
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
        '[data-configured-agent-id="configured-old"]'
      )).not.toBeNull()
    })
    expect(container.textContent).toContain('Executable not found')

    act(() => {
      container.querySelector<HTMLButtonElement>(
        '[data-add-configured-agent]'
      )?.click()
    })
    setControlValue(
      container.querySelector<HTMLInputElement>(
        '[name="agent-name"]'
      ),
      'Private Agent'
    )
    setControlValue(
      container.querySelector<HTMLInputElement>(
        '[name="agent-command"]'
      ),
      'private-agent-acp'
    )
    setControlValue(
      container.querySelector<HTMLTextAreaElement>(
        '[name="agent-arguments"]'
      ),
      '--stdio\nprofile with spaces'
    )

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-save-configured-agent]'
      )?.click()
    })
    expect(agent.api.saveConfiguredAgent).toHaveBeenCalledWith({
      id: null,
      name: 'Private Agent',
      command: 'private-agent-acp',
      args: ['--stdio', 'profile with spaces']
    })
    expect(container.querySelector(
      '[data-configured-agent-id="configured-new"]'
    )).not.toBeNull()

    act(() => {
      container.querySelector<HTMLButtonElement>(
        '[data-edit-configured-agent="configured-new"]'
      )?.click()
    })
    expect(container.querySelector<HTMLInputElement>(
      '[name="agent-name"]'
    )?.value).toBe('Private Agent')
    setControlValue(
      container.querySelector<HTMLInputElement>('[name="agent-name"]'),
      'Private Agent 2'
    )
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-save-configured-agent]'
      )?.click()
    })
    expect(agent.api.saveConfiguredAgent).toHaveBeenLastCalledWith({
      id: 'configured-new',
      name: 'Private Agent 2',
      command: 'private-agent-acp',
      args: ['--stdio', 'profile with spaces']
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-test-configured-agent="configured-new"]'
      )?.click()
    })
    expect(agent.api.testAgentConnection).toHaveBeenCalledWith({
      agentId: 'configured-new'
    })
    expect(container.textContent).toContain('ACP 1')

    act(() => {
      container.querySelector<HTMLButtonElement>(
        '[data-remove-configured-agent="configured-new"]'
      )?.click()
    })
    expect(container.textContent).toContain('Remove this connection?')
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-confirm-remove-configured-agent="configured-new"]'
      )?.click()
    })
    expect(agent.api.removeConfiguredAgent).toHaveBeenCalledWith({
      id: 'configured-new'
    })
    expect(container.querySelector(
      '[data-configured-agent-id="configured-new"]'
    )).toBeNull()
  })

  test('manages local MCP servers without changing the built-in tools', async () => {
    const fixture = createSettingsApi()
    const agent = createAgentApiFixture()
    agent.api.listConfiguredMcpServers = vi.fn(async () => [{
      id: 'mcp-existing',
      name: 'Diagram tools',
      command: 'diagram-mcp',
      args: ['--stdio'],
      enabled: true,
      available: true
    }])
    agent.api.saveConfiguredMcpServer = vi.fn(async (request) => ({
      ...request,
      id: request.id ?? 'mcp-created',
      available: true
    }))
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <AppSettingsSurface api={fixture.api} agentApi={agent.api} />
    ))
    await act(async () => fixture.show())
    act(() => findButton(container, 'MCP & Skills').click())

    await vi.waitFor(() => {
      expect(container.querySelector(
        '[data-configured-mcp-id="mcp-existing"]'
      )).not.toBeNull()
    })
    expect(container.querySelector('[data-built-in-mcp="tylina"]'))
      .not.toBeNull()
    expect(container.textContent).toContain('Always on')

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-toggle-configured-mcp="mcp-existing"]'
      )?.click()
    })
    expect(agent.api.saveConfiguredMcpServer).toHaveBeenLastCalledWith({
      id: 'mcp-existing',
      name: 'Diagram tools',
      command: 'diagram-mcp',
      args: ['--stdio'],
      enabled: false
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-test-configured-mcp="mcp-existing"]'
      )?.click()
    })
    expect(agent.api.testMcpServerConnection).toHaveBeenCalledWith({
      serverId: 'mcp-existing'
    })
    expect(container.textContent).toContain('Configured MCP · 2 tools')

    act(() => {
      container.querySelector<HTMLButtonElement>(
        '[data-add-configured-mcp]'
      )?.click()
    })
    setControlValue(
      container.querySelector<HTMLInputElement>('[name="mcp-name"]'),
      'Reference tools'
    )
    setControlValue(
      container.querySelector<HTMLInputElement>('[name="mcp-command"]'),
      'reference-mcp'
    )
    setControlValue(
      container.querySelector<HTMLTextAreaElement>('[name="mcp-arguments"]'),
      '--stdio\nworkspace profile'
    )
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-save-configured-mcp]'
      )?.click()
    })
    expect(agent.api.saveConfiguredMcpServer).toHaveBeenLastCalledWith({
      id: null,
      name: 'Reference tools',
      command: 'reference-mcp',
      args: ['--stdio', 'workspace profile'],
      enabled: true
    })
    expect(container.querySelector(
      '[data-configured-mcp-id="mcp-created"]'
    )).not.toBeNull()

    act(() => {
      container.querySelector<HTMLButtonElement>(
        '[data-remove-configured-mcp="mcp-created"]'
      )?.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-confirm-remove-configured-mcp="mcp-created"]'
      )?.click()
    })
    expect(agent.api.removeConfiguredMcpServer).toHaveBeenCalledWith({
      id: 'mcp-created'
    })
    expect(container.querySelector(
      '[data-configured-mcp-id="mcp-created"]'
    )).toBeNull()
    expect(container.querySelector('[data-built-in-mcp="tylina"]'))
      .not.toBeNull()
  })

  test('keeps the browser MCP explanation compact and preserves built-in Skills', async () => {
    const fixture = createSettingsApi()
    const agent = createAgentApiFixture()
    agent.api.configuration = { agentProcesses: false, mcpProcesses: false }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    act(() => root.render(
      <AppSettingsSurface api={fixture.api} agentApi={agent.api} />
    ))
    await act(async () => fixture.show('integrations'))

    const explanation = container.querySelector(
      '[data-settings-item="mcp-servers"].appSettingsMcpUnavailable > p'
    )
    expect(explanation?.textContent).toContain('Built-in document tools and Skills')
    expect(container.querySelector('[data-settings-item="built-in-skills"]'))
      .not.toBeNull()
  })
})

async function openFontSettings(section: 'editing' | 'terminal') {
  const { api, show } = createSettingsApi()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  act(() => root.render(<AppSettingsSurface api={api} />))
  await act(async () => show(section))
  return { container, show, save: vi.mocked(api.updateTypographyPreferences) }
}

function createSettingsApi(): {
  api: EditorSettingsApi
  show(section?: EditorSettingsSection): void
} {
  let showHandler = (_section: EditorSettingsSection): void => undefined
  const noChange = (): (() => void) => () => undefined
  const api: EditorSettingsApi = {
    showSettings: vi.fn(async () => undefined),
    onShowSettings(handler) {
      showHandler = handler
      return () => {
        showHandler = (_section: EditorSettingsSection) => undefined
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
    updateAutomaticPreambleEntry: vi.fn(async () => undefined),
    onAutomaticPreambleEntryChange: noChange,
    updateExternalEditAnimationMode: vi.fn(async () => undefined),
    onExternalEditAnimationModeChange: noChange,
    updateTypographyPreferences: vi.fn(async () => undefined),
    onTypographyPreferencesChange: noChange
  }
  return { api, show: (section = 'general') => showHandler(section) }
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}

function setControlValue(
  control: HTMLInputElement | HTMLTextAreaElement | null,
  value: string
): void {
  if (!control) throw new Error('Form control not found')
  const prototype = control instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  setter?.call(control, value)
  control.dispatchEvent(new Event('input', { bubbles: true }))
}

function setSelectValue(select: HTMLSelectElement | null, value: string): void {
  if (!select) throw new Error('Select not found')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value'
  )?.set
  setter?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}
