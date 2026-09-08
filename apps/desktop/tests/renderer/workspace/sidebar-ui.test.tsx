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
          onRequestOpenItem={vi.fn()}
          onCreateDraft={onCreateDraft}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Workspaces')
    expect(container.querySelectorAll('.workspaceSidebarHeader [data-sidebar-view-toggle]')).toHaveLength(1)
    expect(container.querySelector('.workspaceSidebarHeader [data-sidebar-view-button]')).toBeNull()
    expect(container.querySelector('.workspaceSidebarFooter')).toBeNull()
    expect(screenText(container)).not.toContain('Documents')
    expect(container.querySelector('[data-workspace-action="new-draft-row"]')).toBeNull()
    expect(container.querySelector('[data-workspace-action="open-file"]')).toBeNull()
    expect(container.querySelector('[data-workspace-action="open-folder"]')).toBeNull()
    expect(container.querySelector('.workspaceRecentCreateSlot [data-workspace-action="open-item"]')).toBeTruthy()
    expect(container.querySelector('.workspaceSidebarHeader [data-workspace-action="new-draft"]')).toBeNull()
    expect(container.querySelector('.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')).toBeTruthy()

    click(container, '[data-recent-kind="file"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'file', label: 'chapter.typ' })
    )
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')

    click(container, '.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')
    click(container, '[data-workspace-create-menu] button:first-child')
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

  test('cycles the single sidebar view button without showing three permanent buttons', () => {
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
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Outline')
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Files')
  })

  test('a workspace without main opens Typst source on click and selects main only on double click', () => {
    const model = createFileTreeSidebarModel()
    model.workspaces[0].mainFilePath = null
    const onOpenSourceFile = vi.fn(), onSwitchMainFile = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => { root.unmount(); container.remove() })
      root.render(<WorkspaceSidebar model={model} onRequestOpenItem={vi.fn()} onCreateDraft={vi.fn()}
        onOpenRecentEntry={vi.fn()} onDeleteRecentEntry={vi.fn()} onOpenSourceFile={onOpenSourceFile}
        onSwitchMainFile={onSwitchMainFile} isSourceVisible={false} />)
    })
    click(container, '[title="chapters"]')
    click(container, '[title="chapters/intro.typ"]')
    expect(onOpenSourceFile).toHaveBeenCalledExactlyOnceWith('/Users/example/workspace/paper/chapters/intro.typ')
    expect(onSwitchMainFile).not.toHaveBeenCalled()
    doubleClick(container, '[title="chapters/intro.typ"]')
    expect(onSwitchMainFile).toHaveBeenCalledExactlyOnceWith('/Users/example/workspace/paper/chapters/intro.typ')
  })

  test('keeps Typst clicks in Document view while other text opens Source immediately', () => {
    vi.useFakeTimers()
    const onOpenSourceFile = vi.fn()
    const onSwitchMainFile = vi.fn()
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
          model={{
            isCollapsed: false,
            recentEntries: [
              createRecentEntry({
                kind: 'workspace',
                label: 'paper',
                updatedAt: 20,
                isActive: true
              })
            ],
            workspaces: [
              {
                id: '/Users/example/workspace/paper',
                kind: 'project',
                label: 'paper',
                rootPath: '/Users/example/workspace/paper',
                isActive: true,
                isVirtual: false,
                hasUnsavedChanges: false,
                sourceFileCount: 3,
                resourceCount: 1,
                entryCount: 4,
                mainFilePath: '/Users/example/workspace/paper/main.typ',
                files: [],
                treeItems: [
                  {
                    kind: 'folder',
                    path: '/Users/example/workspace/paper/chapters',
                    name: 'chapters',
                    relativePath: 'chapters',
                    depth: 0,
                    isExpanded: true
                  },
                  {
                    kind: 'file',
                    path: '/Users/example/workspace/paper/main.typ',
                    name: 'main.typ',
                    relativePath: 'main.typ',
                    depth: 0,
                    isMain: true,
                    isActive: true,
                    canOpenAsSource: true,
                    canOpenAsMain: true,
                    fileKind: 'typst'
                  },
                  {
                    kind: 'file',
                    path: '/Users/example/workspace/paper/chapters/intro.typ',
                    name: 'intro.typ',
                    relativePath: 'chapters/intro.typ',
                    depth: 1,
                    isMain: false,
                    isActive: false,
                    canOpenAsSource: true,
                    canOpenAsMain: true,
                    fileKind: 'typst'
                  },
                  {
                    kind: 'folder',
                    path: '/Users/example/workspace/paper/images',
                    name: 'images',
                    relativePath: 'images',
                    depth: 0,
                    isExpanded: true
                  },
                  {
                    kind: 'file',
                    path: '/Users/example/workspace/paper/images/logo.svg',
                    name: 'logo.svg',
                    relativePath: 'images/logo.svg',
                    depth: 1,
                    isMain: false,
                    isActive: false,
                    canOpenAsSource: false,
                    canOpenAsMain: false,
                    fileKind: 'image'
                  },
                  {
                    kind: 'file',
                    path: '/Users/example/workspace/paper/notes.md',
                    name: 'notes.md',
                    relativePath: 'notes.md',
                    depth: 0,
                    isMain: false,
                    isActive: false,
                    canOpenAsSource: true,
                    canOpenAsMain: false,
                    fileKind: 'other'
                  }
                ]
              }
            ]
          }}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={onOpenSourceFile}
          onSwitchMainFile={onSwitchMainFile}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    expect(container.querySelector('.workspaceTreeIconFolder')).toBeTruthy()
    expect(container.querySelectorAll('[data-workspace-file-icon="typst"]')).toHaveLength(1)
    expect(container.querySelector('[data-workspace-file-icon="image"]')).toBeNull()
    expect(container.querySelector('.workspaceResourceTree')).toBeNull()
    click(container, '[title="chapters"]')
    expect(container.querySelector('[title="chapters/intro.typ"]')?.getAttribute(
      'data-can-open-source'
    )).toBe('true')
    click(container, '[title="chapters/intro.typ"]')
    expect(container.querySelector('[title="chapters/intro.typ"]')?.getAttribute(
      'data-active'
    )).toBe('false')
    expect(onOpenSourceFile).not.toHaveBeenCalled()
    expect(screenText(container)).not.toContain('Double-click to make this the main file')
    act(() => vi.advanceTimersByTime(499))
    expect(screenText(container)).not.toContain('Double-click to make this the main file')
    act(() => vi.advanceTimersByTime(1))
    expect(screenText(container)).toContain(
      'Double-click to make this the main file, or open Split to view its source.'
    )
    act(() => vi.runOnlyPendingTimers())
    expect(screenText(container)).not.toContain('Double-click to make this the main file')
    expect(onOpenSourceFile).not.toHaveBeenCalled()
    expect(onSwitchMainFile).not.toHaveBeenCalled()

    doubleClick(container, '[title="chapters/intro.typ"]')
    act(() => vi.runOnlyPendingTimers())
    expect(onOpenSourceFile).not.toHaveBeenCalled()
    expect(onSwitchMainFile).toHaveBeenCalledWith(
      '/Users/example/workspace/paper/chapters/intro.typ'
    )

    click(container, '[title="notes.md"]')
    expect(onOpenSourceFile).toHaveBeenCalledWith(
      '/Users/example/workspace/paper/notes.md'
    )

    click(container, '[title="images"]')
    expect(container.querySelector('[title="images/logo.svg"]')?.getAttribute(
      'data-can-open-source'
    )).toBe('false')
  })

  test('lets single-file and Draft sessions enter Files without opening source', () => {
    for (const kind of ['file', 'untitled'] as const) {
      const onOpenSourceFile = vi.fn()
      const onSwitchMainFile = vi.fn()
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
            model={createSingleDocumentSidebarModel(kind)}
            onRequestOpenItem={vi.fn()}
            onCreateDraft={vi.fn()}
            onOpenRecentEntry={vi.fn()}
            onDeleteRecentEntry={vi.fn()}
            onOpenSourceFile={onOpenSourceFile}
            onSwitchMainFile={onSwitchMainFile}
          />
        )
      })

      expect(screenText(container)).toContain('Workspaces')
      click(container, '[data-sidebar-view-toggle]')
      expect(screenText(container)).toContain('Files')
      expect(screenText(container)).toContain(
        kind === 'file' ? 'scratch.typ' : 'main.typ'
      )
      const createFileButton =
        container.querySelector('[data-workspace-action="new-file"]')
      if (kind === 'file') {
        expect(createFileButton).toBeNull()
        const fileRow = container.querySelector<HTMLElement>(
          '[title="scratch.typ"]'
        )
        expect(fileRow?.getAttribute('draggable')).toBe('false')
        contextMenu(container, '[title="scratch.typ"]')
        const menuText =
          container.querySelector('.workspaceContextMenu')?.textContent ?? ''
        expect(menuText).not.toContain('New file')
        expect(menuText).not.toContain('Rename')
        expect(menuText).not.toContain('Delete')
      } else {
        expect(createFileButton).not.toBeNull()
      }
      expect(onOpenSourceFile).not.toHaveBeenCalled()
      expect(onSwitchMainFile).not.toHaveBeenCalled()
    }
  })

  test('reveals an Agent-linked file in Files without switching main or Source', () => {
    let model = createFileTreeSidebarModel()
    const onOpenSourceFile = vi.fn()
    const onSwitchMainFile = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const renderSidebar = (fileRevealRequest: {
      id: number
      path: string
    } | null): void => {
      root.render(
        <WorkspaceSidebar
          model={model}
          fileRevealRequest={fileRevealRequest}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={onOpenSourceFile}
          onSwitchMainFile={onSwitchMainFile}
        />
      )
    }

    act(() => {
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      renderSidebar(null)
    })
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    act(() => renderSidebar({
      id: 1,
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    }))

    expect(screenText(container)).toContain('Files')
    expect(screenText(container)).toContain('intro.typ')
    expect(
      container.querySelector('[title="chapters/intro.typ"]')
        ?.getAttribute('data-revealed')
    ).toBe('true')
    expect(onOpenSourceFile).not.toHaveBeenCalled()
    expect(onSwitchMainFile).not.toHaveBeenCalled()

    click(container, '[title="chapters/intro.typ"]')
    expect(
      container.querySelector('[title="chapters/intro.typ"]')
        ?.getAttribute('data-revealed')
    ).toBe('false')
    model = {
      ...model,
      workspaces: model.workspaces.map((workspace) => ({
        ...workspace,
        treeItems: [...workspace.treeItems]
      }))
    }
    act(() => renderSidebar({
      id: 1,
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    }))
    expect(
      container.querySelector('[title="chapters/intro.typ"]')
        ?.getAttribute('data-revealed')
    ).toBe('false')
  })

  test('searches recent workspaces, file names, and file contents separately', () => {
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
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    click(container, '[data-sidebar-view-toggle]')
    click(container, '[data-sidebar-icon="search"]')
    changeInput(container, '[data-testid="workspace-search-input"]', 'scratch')

    expect(screenText(container)).toContain('scratch.typ')
    expect(screenText(container)).not.toContain('paper')

    click(container, '[data-sidebar-view-toggle]')
    expect(container.querySelector('[data-testid="file-name-search-input"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="file-content-search-input"]')).toBeTruthy()
    changeInput(container, '[data-testid="file-name-search-input"]', 'logo')

    expect(screenText(container)).toContain('logo.svg')
    expect(screenText(container)).toContain('images')
    expect(screenText(container)).not.toContain('intro.typ')

    changeInput(container, '[data-testid="file-content-search-input"]', 'manuscript phrase')
    expect(screenText(container)).not.toContain('logo.svg')
    expect(screenText(container)).not.toContain('intro.typ')

    changeInput(container, '[data-testid="file-name-search-input"]', '')
    expect(screenText(container)).toContain('intro.typ')
    expect(screenText(container)).toContain('chapters')
    expect(screenText(container)).not.toContain('logo.svg')
  })

  test('searches a recent workspace by its persisted main-document summary', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const workspaceEntry = createRecentEntry({
      kind: 'workspace',
      label: 'paper',
      updatedAt: 20
    })
    workspaceEntry.contentSummary = 'Semantic document editing research'

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([workspaceEntry])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-sidebar-icon="search"]')
    changeInput(container, '[data-testid="workspace-search-input"]', 'document editing')

    expect(screenText(container)).toContain('paper')
  })

  test('keeps folders collapsed by default and expands them on click', () => {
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
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).not.toContain('intro.typ')
    click(container, '[title="chapters"]')
    expect(screenText(container)).toContain('intro.typ')
    click(container, '[title="chapters"]')
    expect(screenText(container)).not.toContain('intro.typ')
  })

  test('expands ancestor folders for the active source file but still lets users close them', () => {
    let model = createFileTreeSidebarModel()
    const workspace = model.workspaces[0]
    expect(workspace).toBeTruthy()
    if (!workspace) {
      return
    }

    const nestedActiveFilePath = `${workspace.rootPath}/chapters/methods/overview.typ`
    const nextActiveFilePath = `${workspace.rootPath}/appendix/notes.typ`
    workspace.treeItems = [
      {
        kind: 'folder',
        path: `${workspace.rootPath}/chapters`,
        name: 'chapters',
        relativePath: 'chapters',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'folder',
        path: `${workspace.rootPath}/chapters/methods`,
        name: 'methods',
        relativePath: 'chapters/methods',
        depth: 1,
        isExpanded: true
      },
      {
        kind: 'file',
        path: nestedActiveFilePath,
        name: 'overview.typ',
        relativePath: 'chapters/methods/overview.typ',
        depth: 2,
        isMain: false,
        isActive: true,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst'
      },
      {
        kind: 'folder',
        path: `${workspace.rootPath}/appendix`,
        name: 'appendix',
        relativePath: 'appendix',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'file',
        path: nextActiveFilePath,
        name: 'notes.typ',
        relativePath: 'appendix/notes.typ',
        depth: 1,
        isMain: false,
        isActive: false,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst'
      }
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const renderSidebar = (): void => {
      root.render(
        <WorkspaceSidebar
          model={model}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    }

    act(() => {
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      renderSidebar()
    })

    expect(screenText(container)).toContain('methods')
    expect(screenText(container)).toContain('overview.typ')
    expect(screenText(container)).not.toContain('notes.typ')
    expect(
      container
        .querySelector('[title="chapters/methods/overview.typ"]')
        ?.getAttribute('data-active')
    ).toBe('true')

    click(container, '[title="chapters"]')
    expect(screenText(container)).not.toContain('methods')
    expect(screenText(container)).not.toContain('overview.typ')
    expect(container.querySelector('[title="chapters"]')?.getAttribute('data-active')).toBe('true')

    model = {
      ...model,
      workspaces: [
        {
          ...workspace,
          treeItems: workspace.treeItems.map((item) =>
            item.kind === 'file'
              ? { ...item, isActive: item.path === nextActiveFilePath }
              : item
          )
        }
      ]
    }
    act(renderSidebar)

    expect(screenText(container)).toContain('notes.typ')
    expect(screenText(container)).not.toContain('methods')
    expect(
      container.querySelector('[title="appendix/notes.typ"]')?.getAttribute('data-active')
    ).toBe('true')
    expect(container.querySelector('[title="chapters"]')?.getAttribute('data-active')).toBe(
      'false'
    )
  })
})
