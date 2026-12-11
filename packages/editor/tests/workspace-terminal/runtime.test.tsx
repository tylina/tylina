// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { WorkspaceAgentApi } from '@tylina/editor-host/workspace-agent'
import {
  DEFAULT_TERMINAL_FONT_FAMILY,
  type EditorSettingsApi
} from '@tylina/editor-host/editor-settings'
import { updateEditorTypographyPreferences } from '../../src/app/typography'
import type { WorkspaceTerminalApi } from '@tylina/editor-host/workspace-terminal'
import { ConnectedWorkspaceTerminalLayout } from '../../src/workspace-terminal/runtime'
import {
  persistPreferredWorkspaceAgentId
} from '../../src/workspace-agent/preference'

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  }
}))

const terminalInstances = vi.hoisted(() => [] as Record<string, unknown>[])

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    element: HTMLElement | undefined
    options: Record<string, unknown>
    constructor(options: Record<string, unknown>) {
      this.options = options
      terminalInstances.push(this.options)
    }
    loadAddon(): void {}
    open(element: HTMLElement): void { this.element = element }
    onData(): { dispose(): void } { return { dispose() {} } }
    onResize(): { dispose(): void } { return { dispose() {} } }
    onTitleChange(): { dispose(): void } { return { dispose() {} } }
    attachCustomKeyEventHandler(): void {}
    write(): void {}
    writeln(): void {}
    focus(): void {}
    hasSelection(): boolean { return false }
    getSelection(): string { return '' }
    dispose(): void {}
  }
}))

class TestResizeObserver {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}

(globalThis as typeof globalThis & { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
  TestResizeObserver as unknown as typeof ResizeObserver
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  terminalInstances.length = 0
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace terminal runtime', () => {
  test('updates the active terminal font without recreating its session', async () => {
    const fixture = createTerminalApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const settings = { updateTypographyPreferences: vi.fn(async () => undefined) } as unknown as EditorSettingsApi

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={fixture.api}
          workspaceRootPath="/workspace/synthetic"
          resolvedTheme="light"
        >
          <div>Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    await act(async () => {
      fixture.commands.setPanelOpen?.(true)
      await flushPromises()
    })
    await vi.waitFor(() => expect(terminalInstances).toHaveLength(1))
    expect(terminalInstances[0].fontFamily).toBe(DEFAULT_TERMINAL_FONT_FAMILY)

    await act(async () => {
      await updateEditorTypographyPreferences(settings, {
        terminalFontFamily: 'MesloLGS Nerd Font Mono, monospace'
      })
    })
    expect(terminalInstances).toHaveLength(1)
    expect(terminalInstances[0].fontFamily).toBe('MesloLGS Nerd Font Mono, monospace')
    expect(fixture.api.create).toHaveBeenCalledTimes(1)
    expect(fixture.api.close).not.toHaveBeenCalled()

    await act(async () => {
      await updateEditorTypographyPreferences(settings, {
        terminalFontFamily: DEFAULT_TERMINAL_FONT_FAMILY
      })
    })
    expect(terminalInstances[0].fontFamily).toBe(DEFAULT_TERMINAL_FONT_FAMILY)
  })

  test('keeps existing PTYs across workspace changes and uses the new root for later sessions', async () => {
    const fixture = createTerminalApiFixture()
    const onOpenChange = vi.fn()
    const onMaximizedChange = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={fixture.api}
          workspaceRootPath="/workspace/one"
          resolvedTheme="light"
          onOpenChange={onOpenChange}
          onMaximizedChange={onMaximizedChange}
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    expect(onMaximizedChange).toHaveBeenLastCalledWith(false)
    expect(onOpenChange).toHaveBeenLastCalledWith(false)

    await act(async () => {
      fixture.commands.setPanelOpen?.(true)
      await flushPromises()
    })
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(fixture.api.create).toHaveBeenCalledWith(expect.objectContaining({
      workspaceRootPath: '/workspace/one'
    }))
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(1)
    expect(onOpenChange).toHaveBeenLastCalledWith(true)

    await act(async () => {
      fixture.commands.newSession?.()
      await flushPromises()
    })
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(2)
    expect(container.querySelectorAll('.workspaceTerminalSessionItem')[1]?.getAttribute(
      'data-active'
    )).toBe('true')

    act(() => fixture.commands.setPanelOpen?.(false))
    expect(layout(container).dataset.terminalOpen).toBe('false')
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(2)

    act(() => fixture.commands.toggleMaximized?.())
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(layout(container).dataset.terminalMaximized).toBe('true')
    expect(onMaximizedChange).toHaveBeenLastCalledWith(true)

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={fixture.api}
          workspaceRootPath="/workspace/two"
          resolvedTheme="light"
          onOpenChange={onOpenChange}
          onMaximizedChange={onMaximizedChange}
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(2)
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(layout(container).dataset.terminalMaximized).toBe('true')

    await act(async () => {
      fixture.commands.newSession?.()
      await flushPromises()
    })
    expect(fixture.api.create).toHaveBeenLastCalledWith(expect.objectContaining({
      workspaceRootPath: '/workspace/two'
    }))
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(3)
  })

  test('moves the same terminal sessions between bottom and right layouts', async () => {
    const fixture = createTerminalApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={fixture.api}
          workspaceRootPath="/workspace"
          resolvedTheme="light"
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    await act(async () => {
      fixture.commands.setPanelOpen?.(true)
      await flushPromises()
    })
    await act(async () => {
      fixture.commands.newSession?.()
      await flushPromises()
    })

    expect(layout(container).dataset.terminalPlacement).toBe('bottom')
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(2)
    const moveRight = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Move terminal to right"]'
    )
    expect(moveRight).not.toBeNull()

    act(() => moveRight?.click())
    expect(layout(container).dataset.terminalPlacement).toBe('right')
    expect(container.querySelectorAll('.workspaceTerminalSurface')).toHaveLength(2)
    expect(container.querySelector('[role="tablist"]')?.getAttribute(
      'aria-orientation'
    )).toBe('horizontal')
    expect(fixture.api.create).toHaveBeenCalledTimes(2)
    expect(fixture.api.close).not.toHaveBeenCalled()
    expect(window.localStorage.getItem('tylina.workspaceTerminal.placement')).toBe('right')

    const moveBottom = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Move terminal to bottom"]'
    )
    expect(moveBottom).not.toBeNull()
    act(() => moveBottom?.click())
    expect(layout(container).dataset.terminalPlacement).toBe('bottom')
    expect(fixture.api.create).toHaveBeenCalledTimes(2)
    expect(fixture.api.close).not.toHaveBeenCalled()
  })

  test('restores the right placement and its independent width', async () => {
    window.localStorage.setItem('tylina.workspaceTerminal.placement', 'right')
    window.localStorage.setItem('tylina.workspaceTerminal.width', '612')
    const fixture = createTerminalApiFixture()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={fixture.api}
          workspaceRootPath="/workspace"
          resolvedTheme="light"
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })

    expect(layout(container).dataset.terminalPlacement).toBe('right')
    expect(layout(container).style.getPropertyValue('--workspace-terminal-width')).toBe(
      '612px'
    )
    expect(container.querySelector('[role="tablist"]')?.getAttribute(
      'aria-orientation'
    )).toBe('horizontal')
  })

  test('keeps Agent and Terminal open as independent docks and sessions', async () => {
    persistPreferredWorkspaceAgentId('bundled-codex')
    const terminal = createTerminalApiFixture()
    const agent = createAgentApiFixture()
    const onOpenChange = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={terminal.api}
          agentApi={agent.api}
          agentSelectionContext={{
            kind: 'selection',
            filePath: 'main.typ',
            startLine: 2,
            endLine: 2,
            source: 'Selected'
          }}
          workspaceRootPath="/workspace/one"
          resolvedTheme="light"
          onOpenChange={onOpenChange}
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    expect(agent.api.create).not.toHaveBeenCalled()
    expect(container.querySelector('.workspaceAgentSurface')).toBeNull()
    act(() => {
      agent.show?.()
    })
    await vi.waitFor(() => {
      expect(agent.api.create).toHaveBeenCalledWith({
        workspaceRootPath: '/workspace/one',
        agentId: 'bundled-codex'
      })
    })

    expect(layout(container).dataset.agentOpen).toBe('true')
    expect(layout(container).dataset.terminalOpen).toBe('false')
    expect(terminal.api.create).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    expect(container.querySelector('.workspaceAgentDock')?.getAttribute(
      'aria-hidden'
    )).toBe('false')
    await vi.waitFor(() => {
      expect(container.querySelector('.workspaceAgentComposerContext')?.textContent)
        .toContain('main.typ · line 2')
    })

    await act(async () => {
      root.render(
        <ConnectedWorkspaceTerminalLayout
          api={terminal.api}
          agentApi={agent.api}
          workspaceRootPath="/workspace/two"
          resolvedTheme="light"
          onOpenChange={onOpenChange}
        >
          <div data-testid="editor">Editor</div>
        </ConnectedWorkspaceTerminalLayout>
      )
      await flushPromises()
    })
    expect(agent.api.create).toHaveBeenCalledTimes(2)
    expect(agent.api.create).toHaveBeenLastCalledWith({
      workspaceRootPath: '/workspace/two',
      agentId: 'bundled-codex'
    })

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="New conversation"]'
      )?.click()
      await flushPromises()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-agent-id="bundled-codex"]'
      )?.click()
      await flushPromises()
    })
    expect(agent.api.close).not.toHaveBeenCalled()
    expect(agent.api.create).toHaveBeenLastCalledWith({
      workspaceRootPath: '/workspace/two',
      agentId: 'bundled-codex'
    })
    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-session-switcher] > button'
    )?.click())
    expect(container.querySelectorAll('[role="menuitemradio"]')).toHaveLength(2)
    act(() => container.querySelector<HTMLButtonElement>(
      '[data-agent-session-switcher] > button'
    )?.click())

    await act(async () => {
      terminal.commands.setPanelOpen?.(true)
      await flushPromises()
    })
    expect(layout(container).dataset.agentOpen).toBe('true')
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(terminal.api.create).toHaveBeenCalledOnce()
    expect(agent.api.close).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenLastCalledWith(true)
    expect(container.querySelector('.workspaceAgentSurface')?.getAttribute(
      'data-active'
    )).toBe('true')
    expect(container.querySelector('.workspaceTerminalSurface')?.getAttribute(
      'data-active'
    )).toBe('true')

    await act(async () => {
      agent.show?.()
      await flushPromises()
    })
    expect(layout(container).dataset.agentOpen).toBe('true')
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(container.querySelectorAll(
      '.workspaceTerminalSessionItem[data-active="true"]'
    )).toHaveLength(1)

    act(() => agent.setPanelOpen?.(false))
    expect(layout(container).dataset.agentOpen).toBe('false')
    expect(layout(container).dataset.terminalOpen).toBe('true')
    expect(agent.api.close).not.toHaveBeenCalled()

    act(() => agent.setPanelOpen?.(true))
    expect(layout(container).dataset.agentOpen).toBe('true')
    expect(agent.api.create).toHaveBeenCalledTimes(3)
  })
})

function createTerminalApiFixture(): {
  api: WorkspaceTerminalApi
  commands: TerminalCommands
} {
  let nextId = 0
  const commands: TerminalCommands = {}
  const api: WorkspaceTerminalApi = {
    create: vi.fn(async ({ workspaceRootPath }) => {
      nextId += 1
      return {
        id: `terminal-${nextId}`,
        title: `zsh ${nextId}`,
        cwd: workspaceRootPath,
        shell: '/bin/zsh'
      }
    }),
    attach: vi.fn(async () => undefined),
    write: vi.fn(),
    resize: vi.fn(),
    close: vi.fn(async () => undefined),
    onData: vi.fn(() => () => undefined),
    onExit: vi.fn(() => () => undefined),
    onSetPanelOpen: (handler) => subscribeTerminalCommand(
      commands,
      'setPanelOpen',
      handler
    ),
    onToggleMaximized: (handler) => subscribeTerminalCommand(
      commands,
      'toggleMaximized',
      handler
    ),
    onNewSession: (handler) => subscribeTerminalCommand(commands, 'newSession', handler),
    onCloseActiveSession: (handler) => subscribeTerminalCommand(
      commands,
      'closeActiveSession',
      handler
    ),
    onNextSession: (handler) => subscribeTerminalCommand(commands, 'nextSession', handler),
    onPreviousSession: (handler) => subscribeTerminalCommand(
      commands,
      'previousSession',
      handler
    )
  }
  return { api, commands }
}

function createAgentApiFixture(): {
  api: WorkspaceAgentApi
  setPanelOpen?: (isOpen: boolean) => void
  show?: () => void
} {
  let nextId = 0
  const fixture: {
    api: WorkspaceAgentApi
    setPanelOpen?: (isOpen: boolean) => void
    show?: () => void
  } = {
    api: {
      listAgents: vi.fn(async () => ({
        defaultAgentId: 'bundled-codex',
        agents: [{
          id: 'bundled-codex',
          name: 'Codex',
          description: null,
          source: 'bundled' as const,
          launchHint: null
        }]
      })),
      listConfiguredAgents: vi.fn(async () => []),
      saveConfiguredAgent: vi.fn(async (request) => ({
        ...request,
        id: request.id ?? 'configured-agent',
        available: true
      })),
      removeConfiguredAgent: vi.fn(async () => undefined),
      testAgentConnection: vi.fn(async () => ({
        agentName: 'Configured Agent',
        protocolVersion: 1,
        authenticationRequired: false
      })),
      listConfiguredMcpServers: vi.fn(async () => []),
      saveConfiguredMcpServer: vi.fn(async (request) => ({
        ...request,
        id: request.id ?? 'configured-mcp',
        available: true
      })),
      removeConfiguredMcpServer: vi.fn(async () => undefined),
      testMcpServerConnection: vi.fn(async () => ({
        serverName: 'Configured MCP',
        toolCount: 2
      })),
      create: vi.fn(async ({ workspaceRootPath, agentId }) => {
        nextId += 1
        return {
          id: `agent-${nextId}`,
          agentSessionId: `acp-${nextId}`,
          agentId: agentId ?? 'bundled-codex',
          title: 'Codex',
          workspaceRootPath,
          cwd: workspaceRootPath,
          agentName: 'Codex',
          protocolVersion: 1,
          status: 'ready' as const,
          disconnected: false,
          reconnectable: false,
          authMethods: [],
          capabilities: {
            listSessions: true,
            loadSession: true,
            resumeSession: true,
            deleteSession: true
          },
          configOptions: [],
          commands: [],
          usage: null,
          restoration: null
        }
      }),
      listSessions: vi.fn(async () => ({
        sessions: [],
        nextCursor: null,
        canRestore: true,
        restoresHistory: true,
        canDelete: true
      })),
      restoreSession: vi.fn(async () => ({
        status: 'already-open' as const,
        sessionId: 'agent-1'
      })),
      deleteSession: vi.fn(async () => undefined),
      reconnect: vi.fn(async ({ sessionId }) => ({
        id: sessionId,
        agentSessionId: 'acp-1',
        agentId: 'bundled-codex',
        title: 'Codex',
        workspaceRootPath: '/workspace',
        cwd: '/workspace',
        agentName: 'Codex',
        protocolVersion: 1,
        status: 'ready' as const,
        disconnected: false,
        reconnectable: false,
        authMethods: [],
        capabilities: {
          listSessions: true,
          loadSession: true,
          resumeSession: true,
          deleteSession: true
        },
        configOptions: [],
        commands: [],
        usage: null,
        restoration: null
      })),
      authenticate: vi.fn(async () => undefined),
      prompt: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      setConfigOption: vi.fn(async () => undefined),
      respondPermission: vi.fn(async () => undefined),
      onCatalogChanged: vi.fn(() => () => undefined),
      onMcpServersChanged: vi.fn(() => () => undefined),
      onEvent: vi.fn(() => () => undefined),
      onSetPanelOpen: vi.fn((handler) => {
        fixture.setPanelOpen = handler
        return () => {
          fixture.setPanelOpen = undefined
        }
      }),
      onShow: vi.fn((handler) => {
        fixture.show = handler
        return () => {
          fixture.show = undefined
        }
      })
    }
  }
  return fixture
}

interface TerminalCommands {
  setPanelOpen?: (isOpen: boolean) => void
  toggleMaximized?: () => void
  newSession?: () => void
  closeActiveSession?: () => void
  nextSession?: () => void
  previousSession?: () => void
}

function subscribeTerminalCommand<K extends keyof TerminalCommands>(
  commands: TerminalCommands,
  name: K,
  handler: NonNullable<TerminalCommands[K]>
): () => void {
  commands[name] = handler
  return () => {
    commands[name] = undefined
  }
}

function layout(container: HTMLElement): HTMLElement {
  return container.querySelector('.workspaceTerminalLayout') as HTMLElement
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}
