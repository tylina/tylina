import { act } from 'react'
import { expect } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createWorkspaceSidebarModel, type WorkspaceSidebarModel, type WorkspaceSidebarRecentEntry } from '../../../../../packages/editor/src/workspace/ui-model'

export function createSidebarModel(recentEntries: WorkspaceSidebarRecentEntry[]): WorkspaceSidebarModel {
  return {
    isCollapsed: false,
    recentEntries,
    workspaces: []
  }
}

export function createRecentEntry({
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

export function createFileTreeSidebarModel(): WorkspaceSidebarModel {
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
            fileKind: 'typst',
            searchContent: 'A unique manuscript phrase inside this file.'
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

export function createSingleDocumentSidebarModel(
  kind: 'file' | 'untitled'
): WorkspaceSidebarModel {
  const recent = createRecentEntry({
    kind,
    label: kind === 'file' ? 'scratch.typ' : 'Untitled',
    updatedAt: 20,
    isActive: true
  })
  const workspaceRootPath =
    kind === 'file' ? '/Users/example/Desktop' : recent.rootPath
  const mainFilePath = recent.mainFilePath ?? `${workspaceRootPath}/main.typ`
  const fileName = kind === 'file' ? 'scratch.typ' : 'main.typ'
  return {
    isCollapsed: false,
    recentEntries: [recent],
    workspaces: [{
      id: workspaceRootPath,
      kind: kind === 'untitled' ? 'untitled' : 'project',
      label: recent.label,
      rootPath: workspaceRootPath,
      isActive: true,
      isVirtual: kind === 'untitled',
      hasUnsavedChanges: kind === 'untitled',
      sourceFileCount: 1,
      resourceCount: 0,
      entryCount: 1,
      mainFilePath,
      files: [],
      treeItems: [{
        kind: 'file',
        path: mainFilePath,
        name: fileName,
        relativePath: kind === 'file' ? 'scratch.typ' : 'main.typ',
        depth: 0,
        isMain: true,
        isActive: true,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst'
      }]
    }]
  }
}

export function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  })
}

export function doubleClick(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
    element?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
}

export function contextMenu(container: HTMLElement, selector: string): void {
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

export function changeInput(container: HTMLElement, selector: string, value: string): void {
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

export function clickByText(container: HTMLElement, text: string): void {
  const element = Array.from(container.querySelectorAll<HTMLElement>('button')).find(
    (button) => button.textContent?.trim() === text
  )
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

export async function clickAsync(container: HTMLElement, selector: string): Promise<void> {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  await act(async () => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

export function screenText(container: HTMLElement): string {
  return container.textContent ?? ''
}
