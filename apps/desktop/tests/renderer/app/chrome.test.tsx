// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AppTitlebar,
  resolveAppTitlebarDock,
  useAppTitlebarChrome
} from '../../../../../packages/editor/src/app/chrome'
import { LocaleProvider } from '../../../../../packages/editor/src/app/locale'
import { EditorHostProvider } from '../../../../../packages/editor/src/app/editor-host'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

describe('App titlebar chrome', () => {
  test('a host toolbar receives the same live document controls and releases them on unmount', () => {
    const container = document.createElement('div'), toolbar = document.createElement('header')
    document.body.append(container, toolbar)
    root = createRoot(container)
    const showAgent = vi.fn(), switchMode = vi.fn()
    const render = (split: boolean) => act(() => root!.render(
      <EditorHostProvider host={{ chrome: { documentControls: toolbar } }}><LocaleProvider>
        <AppTitlebar dock="right" editorMode={split ? 'split' : 'document'} isWorkspaceSidebarCollapsed
          isWorkspaceHistoryAvailable isSlidesModeEnabled={false} onToggleAgent={showAgent}
          onToggleSlidesMode={vi.fn()} onShowWorkspaceHistory={vi.fn()} onToggleWorkspaceSidebar={vi.fn()}
          onSwitchMode={switchMode} />
      </LocaleProvider></EditorHostProvider>
    ))
    render(false)
    expect(container.querySelector('button')).toBeNull()
    act(() => toolbar.querySelector<HTMLButtonElement>('.agentButton')!.click())
    expect(showAgent).toHaveBeenCalledOnce()
    act(() => toolbar.querySelector<HTMLButtonElement>('.modeButton')!.click())
    expect(switchMode).toHaveBeenCalledWith('split')
    render(true)
    expect(toolbar.querySelector('.modeButton')!.getAttribute('aria-pressed')).toBe('true')
    act(() => root!.unmount()); root = null
    expect(toolbar.children).toHaveLength(0)
  })

  test('opens the shared Version History runtime from the floating button', () => {
    const onShowWorkspaceHistory = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
            dock="right"
            editorMode="document"
            isWorkspaceSidebarCollapsed={false}
            isWorkspaceHistoryAvailable
            isSlidesModeEnabled={false}
            onToggleSlidesMode={vi.fn()}
            onShowWorkspaceHistory={onShowWorkspaceHistory}
            onToggleWorkspaceSidebar={vi.fn()}
            onSwitchMode={vi.fn()}
          />
        </LocaleProvider>
      )
    })

    const button = container.querySelector<HTMLButtonElement>('[aria-label="Version History"]')
    expect(button?.disabled).toBe(false)
    act(() => button?.click())
    expect(onShowWorkspaceHistory).toHaveBeenCalledOnce()
    expect(onShowWorkspaceHistory.mock.calls[0]).toEqual([])
  })

  test('opens Agent from the floating document chrome', () => {
    const onToggleAgent = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
            dock="right"
            editorMode="document"
            isWorkspaceSidebarCollapsed={false}
            isWorkspaceHistoryAvailable
            isSlidesModeEnabled={false}
            onToggleAgent={onToggleAgent}
            onToggleSlidesMode={vi.fn()}
            onShowWorkspaceHistory={vi.fn()}
            onToggleWorkspaceSidebar={vi.fn()}
            onSwitchMode={vi.fn()}
          />
        </LocaleProvider>
      )
    })

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.appTitlebarControls button'
    ))
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Agent',
      'Slides Mode',
      'Version History',
      'Switch editor mode. Current mode: document.',
      'Close workspaces'
    ])
    act(() => buttons[0]?.click())
    expect(onToggleAgent).toHaveBeenCalledOnce()
  })

  test('places the Slides Mode toggle before Version History', () => {
    const onToggleSlidesMode = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
            dock="right"
            editorMode="document"
            isWorkspaceSidebarCollapsed
            isWorkspaceHistoryAvailable
            isSlidesModeEnabled
            onToggleSlidesMode={onToggleSlidesMode}
            onShowWorkspaceHistory={vi.fn()}
            onToggleWorkspaceSidebar={vi.fn()}
            onSwitchMode={vi.fn()}
          />
        </LocaleProvider>
      )
    })

    const buttons = container.querySelectorAll<HTMLButtonElement>(
      '.appTitlebarControls button'
    )
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Exit Slides Mode')
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true')
    expect(buttons[1]?.getAttribute('aria-label')).toBe('Version History')
    expect(buttons[2]?.getAttribute('aria-label')).toBe(
      'Switch editor mode. Current mode: document.'
    )
    expect(buttons[3]?.getAttribute('aria-label')).toBe('Open workspaces')
    act(() => buttons[0]?.click())
    expect(onToggleSlidesMode).toHaveBeenCalledOnce()
  })

  test('retains a disabled Version History entry before a workspace has a main file', () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
            dock="right"
            editorMode="document"
            isWorkspaceSidebarCollapsed={false}
            isWorkspaceHistoryAvailable={false}
            isSlidesModeEnabled={false}
            onToggleSlidesMode={vi.fn()}
            onShowWorkspaceHistory={vi.fn()}
            onToggleWorkspaceSidebar={vi.fn()}
            onSwitchMode={vi.fn()}
          />
        </LocaleProvider>
      )
    })

    const buttons = container.querySelectorAll<HTMLButtonElement>(
      '.appTitlebarControls button'
    )
    expect(buttons[1]?.getAttribute('aria-label')).toBe('Version History')
    expect(buttons[1]?.disabled).toBe(true)
  })

  test('mirrors the controls so the sidebar toggle stays nearest either corner', () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
            dock="left"
            editorMode="document"
            isWorkspaceSidebarCollapsed
            isWorkspaceHistoryAvailable
            isSlidesModeEnabled={false}
            onToggleSlidesMode={vi.fn()}
            onShowWorkspaceHistory={vi.fn()}
            onToggleWorkspaceSidebar={vi.fn()}
            onSwitchMode={vi.fn()}
          />
        </LocaleProvider>
      )
    })

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>(
      '.appTitlebarControls button'
    ))
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Open workspaces',
      'Switch editor mode. Current mode: document.',
      'Version History',
      'Slides Mode'
    ])
    expect(container.querySelector('.appTitlebar')?.getAttribute('data-dock')).toBe('left')
  })

  test('resolves either top corner and keeps the lower hot zone corner-local', () => {
    expect(resolveAppTitlebarDock(80, 40, 1200)).toBe('left')
    expect(resolveAppTitlebarDock(1120, 40, 1200)).toBe('right')
    expect(resolveAppTitlebarDock(80, 70, 1200)).toBe('left')
    expect(resolveAppTitlebarDock(1120, 70, 1200)).toBe('right')
    expect(resolveAppTitlebarDock(600, 70, 1200)).toBeNull()
    expect(resolveAppTitlebarDock(80, 100, 1200)).toBeNull()
  })

  test('moves the revealed chrome to the corner nearest the pointer', () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    function Harness() {
      const chrome = useAppTitlebarChrome()
      return (
        <div
          data-dock={chrome.titlebarChromeDock}
          data-revealed={chrome.isTitlebarChromeRevealed}
          onPointerMove={chrome.handleAppPointerMove}
        />
      )
    }

    act(() => root?.render(<Harness />))
    const surface = container.firstElementChild as HTMLDivElement
    surface.getBoundingClientRect = () => ({
      x: 200,
      y: 100,
      left: 200,
      top: 100,
      right: 1000,
      bottom: 700,
      width: 800,
      height: 600,
      toJSON: () => ({})
    })
    act(() => {
      surface.dispatchEvent(new MouseEvent('pointermove', {
        bubbles: true,
        clientX: 240,
        clientY: 130
      }))
    })
    expect(surface.dataset.dock).toBe('left')
    expect(surface.dataset.revealed).toBe('true')

    act(() => {
      surface.dispatchEvent(new MouseEvent('pointermove', {
        bubbles: true,
        clientX: 960,
        clientY: 130
      }))
    })
    expect(surface.dataset.dock).toBe('right')
  })
})
