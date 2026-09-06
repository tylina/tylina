// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { WorkspaceSidebar } from '../../../../../packages/editor/src/workspace/sidebar-ui'
import { createWorkspaceSidebarModel } from '../../../../../packages/editor/src/workspace/ui-model'
import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from '../../../../../packages/editor/src/workspace/ui-model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  vi.useRealTimers()
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

import { createSidebarModel, createRecentEntry, createFileTreeSidebarModel, createSingleDocumentSidebarModel, click, doubleClick, contextMenu, changeInput, clickByText, clickAsync, screenText } from './sidebar-test-helpers'
vi.mock('../../../../../packages/editor/src/workspace/collections-storage', () => ({
  useWorkspaceCollections: () => ({ state: { revision: 0, groups: [], assignments: {}, ungroupedCollapsed: false }, ready: true, error: null, change: vi.fn() })
}))

describe('WorkspaceSidebar recent items', () => {
  test('asks for confirmation before removing a draft recent row', () => {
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
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-workspace-action="recent-actions"]')
    click(container, '[data-workspace-action="delete-recent"]')
    expect(onDeleteRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).toContain('Delete this Untitled?')
    expect(screenText(container)).toContain('Delete')
    expect(
      container
        .querySelector('[data-workspace-action="confirm-delete-recent"]')
        ?.getAttribute('data-destructive')
    ).toBe('true')

    click(container, '[data-workspace-action="cancel-delete-recent"]')
    expect(onDeleteRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).not.toContain('Delete this Untitled?')

    click(container, '[data-workspace-action="recent-actions"]')
    click(container, '[data-workspace-action="delete-recent"]')
    click(container, '[data-workspace-action="confirm-delete-recent"]')
    expect(onDeleteRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'untitled', label: 'Untitled' })
    )
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
  })

  test('confirms file and workspace removal as a Recents-only action', () => {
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
            createRecentEntry({
              kind: 'workspace',
              label: 'paper',
              updatedAt: 20,
              isActive: true
            })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    click(container, '[data-workspace-action="recent-actions"]')
    click(container, '[data-workspace-action="delete-recent"]')
    expect(screenText(container)).toContain('Remove from Recents?')
    expect(screenText(container)).toContain('This does not delete files on disk.')
    expect(screenText(container)).toContain('Remove from Recents')
    expect(
      container
        .querySelector('[data-workspace-action="confirm-delete-recent"]')
        ?.getAttribute('data-destructive')
    ).toBe('false')

    click(container, '[data-workspace-action="confirm-delete-recent"]')
    expect(onDeleteRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'workspace', label: 'paper', isActive: true })
    )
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
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    const activeButton = container.querySelector<HTMLButtonElement>('[data-recent-kind="workspace"]')
    expect(activeButton?.getAttribute('aria-current')).toBe('page')
    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).toContain('Workspaces')
  })

  test('opens a same-directory Folder while its standalone file is active', () => {
    const rootPath = '/Users/example/workspace/paper'
    const mainFilePath = `${rootPath}/main.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: { [mainFilePath]: '= Paper\n' }
    })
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
          model={createWorkspaceSidebarModel({
            workspaces: [workspace],
            activeWorkspaceRootPath: rootPath,
            activeRecentEntryKind: 'file',
            recentEntries: [
              {
                kind: 'file',
                rootPath: mainFilePath,
                mainFilePath,
                label: 'main.typ',
                updatedAt: 20
              },
              {
                kind: 'workspace',
                rootPath,
                mainFilePath,
                label: 'paper',
                updatedAt: 10
              }
            ]
          })}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    const fileButton = container.querySelector<HTMLButtonElement>('[data-recent-kind="file"]')
    const folderButton = container.querySelector<HTMLButtonElement>(
      '[data-recent-kind="workspace"]'
    )
    expect(fileButton?.getAttribute('aria-current')).toBe('page')
    expect(folderButton?.disabled).toBe(false)

    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'workspace', rootPath })
    )
  })

  test('opens a compact file-or-folder menu from the recent tail slot', async () => {
    const onRequestOpenItem = vi.fn<
      (kind: 'file' | 'workspace') => Promise<'file' | 'workspace' | null>
    >().mockImplementation(async (kind) => kind)
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 20, isActive: true })
          ])}
          onRequestOpenItem={onRequestOpenItem}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    await clickAsync(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="open-item"]')
    expect(onRequestOpenItem).not.toHaveBeenCalled()
    expect(container.querySelector('[data-workspace-open-menu]')).toBeTruthy()
    expect(screenText(container)).toContain('Workspaces')

    await clickAsync(container, '[data-workspace-open-menu] button:first-child')
    expect(onRequestOpenItem).toHaveBeenLastCalledWith('file')
    expect(screenText(container)).toContain('Workspaces')

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="open-item"]')
    await clickAsync(container, '[data-workspace-open-menu] button:last-child')
    expect(onRequestOpenItem).toHaveBeenLastCalledWith('workspace')
    expect(screenText(container)).toContain('Files')
  })

  test('opens a compact draft-or-template menu from the recent tail slot', async () => {
    const onCreateDraft = vi.fn()
    const onOpenTemplateGallery = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={onCreateDraft}
          onOpenTemplateGallery={onOpenTemplateGallery}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')
    expect(onCreateDraft).not.toHaveBeenCalled()
    expect(container.querySelector('[data-workspace-create-menu]')).toBeTruthy()
    expect(screenText(container)).toContain('New Draft')
    expect(screenText(container)).toContain('Choose from Templates')

    await clickAsync(container, '[data-workspace-create-menu] button:first-child')
    expect(onCreateDraft).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-workspace-create-menu]')).toBeNull()

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')
    clickByText(container, 'Choose from Templates')
    expect(onOpenTemplateGallery).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-workspace-create-menu]')).toBeNull()
  })

})
