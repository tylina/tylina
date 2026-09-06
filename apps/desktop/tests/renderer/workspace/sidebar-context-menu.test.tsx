// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceSidebar } from '../../../../../packages/editor/src/workspace/sidebar-ui'
import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from '../../../../../packages/editor/src/workspace/ui-model'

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

vi.mock('../../../../../packages/editor/src/workspace/collections-storage', () => ({
  useWorkspaceCollections: () => ({ state: { revision: 0, groups: [], assignments: {}, ungroupedCollapsed: false }, ready: true, error: null, change: vi.fn() })
}))

describe('WorkspaceSidebar context menus', () => {
  test('shows Typst Document navigation roles and dispatches their toggles', () => {
    const onSwitchMainFile = vi.fn()
    const onToggleDocumentFileInvisible = vi.fn()
    const onToggleDocumentFileFocus = vi.fn()
    const model = createFileTreeSidebarModel()
    const intro = model.workspaces[0]?.treeItems.find(
      (item) => item.kind === 'file' && item.name === 'intro.typ'
    )
    if (intro?.kind === 'file') intro.isDocumentInvisible = true
    const main = model.workspaces[0]?.treeItems.find(
      (item) => item.kind === 'file' && item.name === 'main.typ'
    )
    if (main?.kind === 'file') main.isDocumentFocus = true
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
          model={model}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={onSwitchMainFile}
          onToggleDocumentFileInvisible={onToggleDocumentFileInvisible}
          onToggleDocumentFileFocus={onToggleDocumentFileFocus}
        />
      )
    })

    click(container, '[title="chapters"]')
    expect(
      container.querySelector('[title="chapters/intro.typ"] [data-kind="ignore"]')?.textContent
    ).toBe('ignore')
    expect(container.querySelector('[title="main.typ"] [data-kind="main"]')?.textContent)
      .toBe('main')
    expect(container.querySelector('[title="main.typ"] [data-kind="focus"]')?.textContent)
      .toBe('focus')
    contextMenu(container, '[title="chapters/intro.typ"]')
    expect(menuItemByText(container, 'Main file')?.getAttribute('aria-checked')).toBe('false')
    expect(menuItemByText(container, 'Ignore in Document')?.getAttribute('aria-checked'))
      .toBe('true')
    expect(menuItemByText(container, 'Focus in Document')?.getAttribute('aria-checked'))
      .toBe('false')
    clickByText(container, 'Main file')
    expect(onSwitchMainFile).toHaveBeenCalledWith(
      '/Users/example/workspace/paper/chapters/intro.typ'
    )

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Ignore in Document')
    expect(onToggleDocumentFileInvisible).toHaveBeenCalledWith(
      '/Users/example/workspace/paper/chapters/intro.typ'
    )

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Focus in Document')
    expect(onToggleDocumentFileFocus).toHaveBeenCalledWith(
      '/Users/example/workspace/paper/chapters/intro.typ'
    )

    click(container, '[title="images"]')
    contextMenu(container, '[title="images/logo.svg"]')
    expect(screenText(container)).not.toContain('Focus in Document')
  })

  test('opens a file tree context menu with real action callbacks', () => {
    const onCreateWorkspaceEntry = vi.fn()
    const onRenameWorkspaceEntry = vi.fn()
    const onDeleteWorkspaceEntry = vi.fn()
    const onRevealWorkspacePath = vi.fn()
    const onShowWorkspacePathInfo = vi.fn()
    const onOpenWorkspacePath = vi.fn()
    const onCopyWorkspacePath = vi.fn()
    const onCopyWorkspaceText = vi.fn()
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
          onCreateWorkspaceEntry={onCreateWorkspaceEntry}
          onRenameWorkspaceEntry={onRenameWorkspaceEntry}
          onDeleteWorkspaceEntry={onDeleteWorkspaceEntry}
          onRevealWorkspacePath={onRevealWorkspacePath}
          onShowWorkspacePathInfo={onShowWorkspacePathInfo}
          onOpenWorkspacePath={onOpenWorkspacePath}
          onCopyWorkspacePath={onCopyWorkspacePath}
          onCopyWorkspaceText={onCopyWorkspaceText}
        />
      )
    })

    contextMenu(container, '[title="chapters"]')
    expect(screenText(container)).toContain('New file')
    expect(screenText(container)).toContain('New folder')
    expect(screenText(container)).toContain('Reveal in File Manager')
    expect(screenText(container)).toContain('Show info')
    expect(screenText(container)).toContain('Open with default application')
    expect(screenText(container)).toContain('Copy full path')
    expect(screenText(container)).toContain('Copy relative path')

    click(container, '.workspaceContextMenuButton')
    const createInput = container.querySelector<HTMLInputElement>(
      '[data-workspace-tree-inline-editor="create-file"] input'
    )
    expect(createInput?.value).toBe('untitled.typ')
    expect(createInput?.selectionStart).toBe(0)
    expect(createInput?.selectionEnd).toBe('untitled.typ'.length)
    changeInput(container, '[data-workspace-tree-inline-editor="create-file"] input', 'README')
    submit(container, '[data-workspace-tree-inline-editor="create-file"]')
    expect(onCreateWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      parentPath: '/Users/example/workspace/paper/chapters',
      name: 'README',
      kind: 'file'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Rename')
    changeInput(container, '[data-workspace-tree-inline-editor="rename"] input', 'renamed.typ')
    submit(container, '[data-workspace-tree-inline-editor="rename"]')
    expect(onRenameWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      path: '/Users/example/workspace/paper/chapters/intro.typ',
      name: 'renamed.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Delete')
    expect(container.querySelector('[data-workspace-delete-dialog]')).toBeTruthy()
    click(container, '[data-workspace-delete-confirm]')
    expect(onDeleteWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Show info')
    expect(onShowWorkspacePathInfo).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Open with default application')
    expect(onOpenWorkspacePath).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Copy full path')
    expect(onCopyWorkspacePath).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Copy relative path')
    expect(onCopyWorkspaceText).toHaveBeenCalledWith('chapters/intro.typ')

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Reveal in File Manager')
    expect(onRevealWorkspacePath).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      path: '/Users/example/workspace/paper/chapters/intro.typ'
    })

  })

  test('exposes persisted Draft files through the same host path actions', () => {
    const entry = createRecentEntry({
      kind: 'untitled',
      label: 'notes',
      updatedAt: 20,
      isActive: true
    })
    const onShowWorkspacePathInfo = vi.fn()
    const onOpenWorkspacePath = vi.fn()
    const onCopyWorkspacePath = vi.fn()
    const onRevealWorkspacePath = vi.fn()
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
          model={createSidebarModel([entry])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
          onShowWorkspacePathInfo={onShowWorkspacePathInfo}
          onOpenWorkspacePath={onOpenWorkspacePath}
          onCopyWorkspacePath={onCopyWorkspacePath}
          onRevealWorkspacePath={onRevealWorkspacePath}
        />
      )
    })

    const selector = '[data-recent-kind="untitled"]'
    contextMenu(container, selector)
    expect(screenText(container)).toContain('Rename')
    expect(screenText(container)).toContain('Show info')
    expect(screenText(container)).toContain('Open with default application')
    expect(screenText(container)).toContain('Copy full path')
    expect(screenText(container)).toContain('Reveal in File Manager')
    expect(screenText(container)).toContain('Delete Draft')

    const request = {
      rootPath: '/drafts/20260706-154530',
      path: '/drafts/20260706-154530/main.typ'
    }
    clickByText(container, 'Show info')
    expect(onShowWorkspacePathInfo).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Open with default application')
    expect(onOpenWorkspacePath).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Copy full path')
    expect(onCopyWorkspacePath).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Reveal in File Manager')
    expect(onRevealWorkspacePath).toHaveBeenCalledWith(request)
  })

  test('routes Draft file-tree path actions through its virtual workspace identity', () => {
    const onShowWorkspacePathInfo = vi.fn()
    const onOpenWorkspacePath = vi.fn()
    const onCopyWorkspacePath = vi.fn()
    const onRevealWorkspacePath = vi.fn()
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
          model={createDraftFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
          onShowWorkspacePathInfo={onShowWorkspacePathInfo}
          onOpenWorkspacePath={onOpenWorkspacePath}
          onCopyWorkspacePath={onCopyWorkspacePath}
          onRevealWorkspacePath={onRevealWorkspacePath}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')
    const selector = '[title="notes.typ"]'
    const request = {
      rootPath: '/drafts/20260706-154530',
      path: '/drafts/20260706-154530/notes.typ'
    }

    contextMenu(container, selector)
    clickByText(container, 'Show info')
    expect(onShowWorkspacePathInfo).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Open with default application')
    expect(onOpenWorkspacePath).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Copy full path')
    expect(onCopyWorkspacePath).toHaveBeenCalledWith(request)
    contextMenu(container, selector)
    clickByText(container, 'Reveal in File Manager')
    expect(onRevealWorkspacePath).toHaveBeenCalledWith(request)
  })

  test('opens the root context menu from file-tree whitespace', () => {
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

    contextMenu(container, '.workspaceFileTree')
    expect(screenText(container)).toContain('New file')
    expect(screenText(container)).toContain('New folder')
    expect(screenText(container)).not.toContain('Rename')
    expect(screenText(container)).not.toContain('Delete')
  })

  test('commits valid inline names on blur and cancels invalid or duplicate names', () => {
    const onCreateWorkspaceEntry = vi.fn()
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
          onCreateWorkspaceEntry={onCreateWorkspaceEntry}
        />
      )
    })

    click(container, '[data-workspace-action="new-file"]')
    changeInput(container, '[data-workspace-tree-inline-editor="create-file"] input', 'notes.md')
    blurInput(container, '[data-workspace-tree-inline-editor="create-file"] input')
    expect(onCreateWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      parentPath: '/Users/example/workspace/paper',
      name: 'notes.md',
      kind: 'file'
    })

    click(container, '[data-workspace-action="new-file"]')
    changeInput(container, '[data-workspace-tree-inline-editor="create-file"] input', 'main.typ')
    blurInput(container, '[data-workspace-tree-inline-editor="create-file"] input')
    expect(onCreateWorkspaceEntry).toHaveBeenCalledTimes(1)

    click(container, '[data-workspace-action="new-folder"]')
    changeInput(container, '[data-workspace-tree-inline-editor="create-folder"] input', ' ')
    blurInput(container, '[data-workspace-tree-inline-editor="create-folder"] input')
    expect(onCreateWorkspaceEntry).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-workspace-tree-inline-editor]')).toBeNull()
  })

  test('places new files last and new folders after existing folder subtrees', () => {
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

    click(container, '[title="chapters"]')
    click(container, '[title="images"]')
    click(container, '[data-workspace-action="new-file"]')
    expect(treeRowOrder(container)).toEqual([
      'chapters',
      'chapters/intro.typ',
      'images',
      'images/logo.svg',
      'main.typ',
      'create-file'
    ])
    cancelInlineEditor(container)

    click(container, '[data-workspace-action="new-folder"]')
    expect(treeRowOrder(container)).toEqual([
      'chapters',
      'chapters/intro.typ',
      'images',
      'images/logo.svg',
      'create-folder',
      'main.typ'
    ])
    const folderEditor = container.querySelector(
      '[data-workspace-tree-inline-editor="create-folder"]'
    )
    expect(folderEditor?.querySelector('[data-workspace-folder-disclosure]')).toBeTruthy()
    expect(folderEditor?.querySelectorAll('.workspaceTreeIcon')).toHaveLength(2)
  })

  test('confirms internal moves and external copies before mutating the workspace', () => {
    const onMoveWorkspaceEntry = vi.fn()
    const onImportWorkspaceEntries = vi.fn()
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
          onMoveWorkspaceEntry={onMoveWorkspaceEntry}
          onImportWorkspaceEntries={onImportWorkspaceEntries}
          resolveDroppedFilePath={(file) => `/external/${file.name}`}
        />
      )
    })

    drop(container, '[title="chapters"]', {
      types: ['application/x-tylina-workspace-entry'],
      files: [],
      data: {
        'application/x-tylina-workspace-entry': JSON.stringify({
          rootPath: '/Users/example/workspace/paper',
          path: '/Users/example/workspace/paper/main.typ',
          relativePath: 'main.typ',
          name: 'main.typ',
          kind: 'file'
        })
      }
    })
    expect(container.querySelector('[data-workspace-transfer-dialog]')).toBeTruthy()
    click(container, '[data-workspace-transfer-confirm]')
    expect(onMoveWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      path: '/Users/example/workspace/paper/main.typ',
      targetParentPath: '/Users/example/workspace/paper/chapters'
    })

    drop(container, '.workspaceFileTree', {
      types: ['Files'],
      files: [new File(['notes'], 'notes.md')]
    })
    expect(container.querySelector('[data-workspace-transfer-dialog]')).toBeTruthy()
    click(container, '[data-workspace-transfer-confirm]')
    expect(onImportWorkspaceEntries).toHaveBeenCalledWith({
      rootPath: '/Users/example/workspace/paper',
      currentMainFilePath: '/Users/example/workspace/paper/main.typ',
      sourcePaths: ['/external/notes.md'],
      targetParentPath: '/Users/example/workspace/paper'
    })
  })

  test('closes the file tree context menu on an outside pointer press or window blur', () => {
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

    contextMenu(container, '[title="main.typ"]')
    expect(container.querySelector('.workspaceContextMenu')).toBeTruthy()

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('.workspaceContextMenu')).toBeNull()

    contextMenu(container, '[title="main.typ"]')
    expect(container.querySelector('.workspaceContextMenu')).toBeTruthy()

    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(container.querySelector('.workspaceContextMenu')).toBeNull()
  })

  test('highlights the active recent project and exposes its common context actions', () => {
    const onRenameRecentEntry = vi.fn()
    const onShowWorkspacePathInfo = vi.fn()
    const onOpenWorkspacePath = vi.fn()
    const onRevealWorkspacePath = vi.fn()
    const onCopyWorkspaceText = vi.fn()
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
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 20, isActive: true })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
          onRenameRecentEntry={onRenameRecentEntry}
          onShowWorkspacePathInfo={onShowWorkspacePathInfo}
          onOpenWorkspacePath={onOpenWorkspacePath}
          onRevealWorkspacePath={onRevealWorkspacePath}
          onCopyWorkspaceText={onCopyWorkspaceText}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')

    const activeItem = container.querySelector('[data-recent-kind="workspace"]')
    expect(activeItem?.getAttribute('data-active')).toBe('true')
    expect(activeItem?.getAttribute('aria-current')).toBe('page')

    contextMenu(container, '[data-recent-kind="workspace"]')
    expect(screenText(container)).toContain('Rename')
    expect(screenText(container)).toContain('Show info')
    expect(screenText(container)).toContain('Open with default application')
    expect(screenText(container)).toContain('Copy full path')
    expect(screenText(container)).toContain('Reveal in File Manager')
    expect(screenText(container)).toContain('Remove from Recents')

    clickByText(container, 'Rename')
    expect(container.querySelector('[data-workspace-name-dialog]')).toBeTruthy()
    changeInput(container, '[data-workspace-name-input]', 'thesis')
    click(container, '[data-workspace-name-confirm]')
    expect(onRenameRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'workspace', label: 'paper' }),
      'thesis'
    )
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
      ? `/Users/example/workspace/${label}`
      : kind === 'untitled'
        ? '/drafts/20260706-154530'
        : `/Users/example/Desktop/${label}`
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

function createFileTreeSidebarModel(): WorkspaceSidebarModel {
  return {
    isCollapsed: false,
    recentEntries: [
      createRecentEntry({
        kind: 'workspace',
        label: 'paper',
        updatedAt: 20,
        isActive: true
      }),
      createRecentEntry({ kind: 'file', label: 'scratch.typ', updatedAt: 10 })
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
        sourceFileCount: 2,
        resourceCount: 1,
        entryCount: 3,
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
            path: '/Users/example/workspace/paper/main.typ',
            name: 'main.typ',
            relativePath: 'main.typ',
            depth: 0,
            isMain: true,
            isActive: true,
            canOpenAsSource: true,
            canOpenAsMain: true,
            fileKind: 'typst'
          }
        ]
      }
    ]
  }
}

function createDraftFileTreeSidebarModel(): WorkspaceSidebarModel {
  const rootPath = '/drafts/20260706-154530'
  const mainFilePath = `${rootPath}/main.typ`
  return {
    isCollapsed: false,
    recentEntries: [
      createRecentEntry({
        kind: 'untitled',
        label: 'notes',
        updatedAt: 20,
        isActive: true
      })
    ],
    workspaces: [{
      id: rootPath,
      kind: 'untitled',
      label: 'notes',
      rootPath,
      isActive: true,
      isVirtual: true,
      hasUnsavedChanges: false,
      sourceFileCount: 2,
      resourceCount: 0,
      entryCount: 2,
      mainFilePath,
      files: [],
      treeItems: [
        {
          kind: 'file',
          path: mainFilePath,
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
          path: `${rootPath}/notes.typ`,
          name: 'notes.typ',
          relativePath: 'notes.typ',
          depth: 0,
          isMain: false,
          isActive: false,
          canOpenAsSource: true,
          canOpenAsMain: true,
          fileKind: 'typst'
        }
      ]
    }]
  }
}

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function doubleClick(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
}

function contextMenu(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        clientX: 24,
        clientY: 24
      })
    )
  })
}

function changeInput(container: HTMLElement, selector: string, value: string): void {
  const element = container.querySelector<HTMLInputElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    if (element) {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(element, value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })
}

function blurInput(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLInputElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.blur()
  })
}

function cancelInlineEditor(container: HTMLElement): void {
  const input = container.querySelector<HTMLInputElement>('[data-workspace-tree-inline-editor] input')
  expect(input).toBeTruthy()
  act(() => {
    input?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  })
}

function treeRowOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(
    '[data-workspace-tree-row], [data-workspace-tree-inline-editor]'
  )).map((element) =>
    element.dataset.workspaceTreeInlineEditor ?? element.getAttribute('title') ?? ''
  )
}

function submit(container: HTMLElement, selector: string): void {
  const form = container.querySelector<HTMLFormElement>(selector)
  expect(form).toBeTruthy()
  act(() => {
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

function drop(
  container: HTMLElement,
  selector: string,
  transfer: {
    types: string[]
    files: File[]
    data?: Record<string, string>
  }
): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  const dataTransfer = {
    types: transfer.types,
    files: transfer.files,
    dropEffect: 'none',
    effectAllowed: 'all',
    getData: (type: string) => transfer.data?.[type] ?? '',
    setData: vi.fn()
  }
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  act(() => {
    element?.dispatchEvent(event)
  })
}

function clickByText(container: HTMLElement, text: string): void {
  const element = Array.from(container.querySelectorAll<HTMLElement>('button')).find(
    (button) => button.textContent?.trim() === text
  )
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function menuItemByText(container: HTMLElement, text: string): HTMLElement | undefined {
  return Array.from(container.querySelectorAll<HTMLElement>('[role^="menuitem"]')).find(
    (item) => item.textContent?.trim() === text
  )
}

async function clickAsync(container: HTMLElement, selector: string): Promise<void> {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  await act(async () => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function screenText(container: HTMLElement): string {
  return container.textContent ?? ''
}
