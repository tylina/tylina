// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AppTitlebar } from '../../../src/renderer/src/app/chrome'
import { LocaleProvider } from '../../../src/renderer/src/app/locale'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

describe('App titlebar chrome', () => {
  test('opens the shared Version History runtime from the floating button', () => {
    const onShowWorkspaceHistory = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(
        <LocaleProvider>
          <AppTitlebar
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
})
