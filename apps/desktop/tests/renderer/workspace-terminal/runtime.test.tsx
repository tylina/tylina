// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { WorkspaceTerminalApi } from '../../../src/shared/workspace-terminal'
import { ConnectedWorkspaceTerminalLayout } from '../../../src/renderer/src/workspace-terminal/runtime'

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  }
}))

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    element: HTMLElement | undefined
    options: Record<string, unknown>
    constructor(options: Record<string, unknown>) {
      this.options = options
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
  document.body.replaceChildren()
  window.localStorage.clear()
})

describe('workspace terminal runtime', () => {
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
