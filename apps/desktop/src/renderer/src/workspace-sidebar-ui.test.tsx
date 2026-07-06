// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceSidebar } from './workspace-sidebar-ui'
import type { WorkspaceSidebarModel, WorkspaceSidebarRecentEntry } from './workspace-ui-model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('WorkspaceSidebar', () => {
  test('keeps single-file and untitled recent entries in Workspaces while folders open Files', () => {
    const onOpenRecentEntry = vi.fn()
    const onCreateDraft = vi.fn()
    const onDeleteRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'file', label: 'chapter.typ', updatedAt: 30 }),
            createRecentEntry({ kind: 'untitled', label: 'Untitled', updatedAt: 20 }),
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 10 })
          ])}
          onRequestOpenFile={vi.fn()}
          onRequestOpenFolder={vi.fn()}
          onCreateDraft={onCreateDraft}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Workspaces')
    expect(container.querySelector('[data-workspace-action="new-draft-row"]')).toBeNull()

    click(container, '[data-recent-kind="file"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'file', label: 'chapter.typ' })
    )
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')

    click(container, '[data-workspace-action="new-draft"]')
    expect(onCreateDraft).toHaveBeenCalledTimes(1)
    expect(screenText(container)).toContain('Workspaces')

    click(container, '[data-recent-kind="untitled"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'untitled', label: 'Untitled' })
    )
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')

    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'workspace', label: 'paper' })
    )
    expect(screenText(container)).toContain('Files')
  })

  test('removes a recent row through a separate icon without opening it', () => {
    const onOpenRecentEntry = vi.fn()
    const onDeleteRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'untitled', label: 'Untitled', updatedAt: 20 })
          ])}
          onRequestOpenFile={vi.fn()}
          onRequestOpenFolder={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-workspace-action="delete-recent"]')
    expect(onDeleteRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'untitled', label: 'Untitled' })
    )
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
  })

  test('does not reopen the already active recent row', () => {
    const onOpenRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({
              kind: 'workspace',
              label: 'paper',
              updatedAt: 20,
              isActive: true
            })
          ])}
          onRequestOpenFile={vi.fn()}
          onRequestOpenFolder={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    const activeButton = container.querySelector<HTMLButtonElement>('[data-recent-kind="workspace"]')
    expect(activeButton?.disabled).toBe(true)
    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).toContain('Workspaces')
  })
})

function createSidebarModel(recentEntries: WorkspaceSidebarRecentEntry[]): WorkspaceSidebarModel {
  return {
    isCollapsed: false,
    recentEntries,
    workspaces: []
  }
}

function createRecentEntry({
  kind,
  label,
  updatedAt,
  isActive = false
}: {
  kind: WorkspaceSidebarRecentEntry['kind']
  label: string
  updatedAt: number
  isActive?: boolean
}): WorkspaceSidebarRecentEntry {
  const rootPath =
    kind === 'workspace'
      ? `/Users/orangex4/workspace/${label}`
      : kind === 'untitled'
        ? '/drafts/20260706-154530'
        : `/Users/orangex4/Desktop/${label}`
  const mainFilePath = kind === 'workspace' || kind === 'untitled' ? `${rootPath}/main.typ` : rootPath

  return {
    id: `${kind}:${rootPath}:${mainFilePath}`,
    kind,
    label,
    title: label,
    pathSummary: rootPath,
    contentSummary: kind === 'workspace' ? null : 'Example document',
    rootPath,
    mainFilePath,
    subtitle: 'main.typ',
    isActive,
    updatedAt
  }
}

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function screenText(container: HTMLElement): string {
  return container.textContent ?? ''
}
