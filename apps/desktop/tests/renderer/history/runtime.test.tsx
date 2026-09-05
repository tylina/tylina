// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  createWorkspaceState,
  type DocumentNode
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '@tylina/editor-host/workspace-history'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { WorkspaceHistoryRuntime } from '../../../../../packages/editor/src/history/runtime'

// Match the real Chromium checks. Happy DOM does not consume the promised Blob
// used by Monaco's Safari clipboard workaround when it simulates a click.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true, value: 'Mozilla/5.0 AppleWebKit/537.36 Chrome/149.0.0.0 Safari/537.36'
  })
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const roots: Array<ReturnType<typeof createRoot>> = []
const sourceRuntimes: EditorSourceRuntime[] = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  sourceRuntimes.splice(0).forEach((runtime) => runtime.dispose())
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('Workspace History runtime', () => {
  test('opens from a floating chrome request without duplicating modal state', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const api = createEmptyHistoryApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          openRequest={{ id: 0, target: null }}
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          openRequest={{ id: 1, target: null }}
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    expect(document.querySelector('[role="dialog"]')?.textContent)
      .toContain('Version History')
    expect(api.list).toHaveBeenCalledWith('/workspace')
  })

  test('opens the exact requested checkpoint and changed file', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const requestedEntry: WorkspaceHistoryEntry = {
      id: '2000-bbbbbbbbbbbb',
      createdAt: 2_000,
      updatedAt: 2_000,
      sourceRevision: 2,
      mainFilePath: '/workspace/main.typ',
      contentHash: 'b'.repeat(64),
      checkpoint: true,
      changes: [
        {
          path: '/workspace/other.typ',
          kind: 'modified',
          addedLines: 1,
          removedLines: 1
        },
        {
          path: '/workspace/main.typ',
          kind: 'modified',
          addedLines: 1,
          removedLines: 1
        }
      ]
    }
    const latestEntry = {
      ...requestedEntry,
      id: '3000-cccccccccccc',
      createdAt: 3_000,
      updatedAt: 3_000,
      contentHash: 'c'.repeat(64)
    }
    const version: WorkspaceHistoryVersion = {
      entry: requestedEntry,
      files: {
        '/workspace/main.typ': '= Agent edit\n',
        '/workspace/other.typ': 'After\n'
      },
      previousFiles: {
        '/workspace/main.typ': '= Before\n',
        '/workspace/other.typ': 'Before\n'
      }
    }
    const api: WorkspaceHistoryApi = {
      record: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue([latestEntry, requestedEntry]),
      read: vi.fn().mockImplementation(async ({ id }) =>
        id === requestedEntry.id ? version : null
      ),
      onShow: () => () => undefined
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          openRequest={{
            id: 1,
            target: {
              rootPath: '/workspace',
              entryId: requestedEntry.id,
              filePath: '/workspace/main.typ'
            }
          }}
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    expect(api.read).toHaveBeenCalledWith({
      rootPath: '/workspace',
      id: requestedEntry.id
    })
    expect(container.querySelector(
      '.workspaceHistoryChanges nav button[data-active="true"] span'
    )?.textContent).toBe('main.typ')
  })

  test.each(['apply', 'cancel'] as const)('records canonical source and checkpoints before restore: %s', async (action) => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const entry: WorkspaceHistoryEntry = {
      id: '1000-aaaaaaaaaaaa',
      createdAt: 1_000,
      updatedAt: 1_000,
      sourceRevision: 0,
      mainFilePath: workspace.mainFilePath,
      contentHash: 'a'.repeat(64),
      changes: [{
        path: workspace.mainFilePath,
        kind: 'modified',
        addedLines: 1,
        removedLines: 1
      }]
    }
    const version: WorkspaceHistoryVersion = {
      entry,
      files: { '/workspace/main.typ': '= Previous\n' },
      previousFiles: { '/workspace/main.typ': '= Original\n' }
    }
    let show: (() => void) | null = null
    const api: WorkspaceHistoryApi = {
      record: vi.fn().mockResolvedValue(entry),
      list: vi.fn().mockResolvedValue([entry]),
      read: vi.fn().mockResolvedValue(version),
      onShow(handler) {
        show = handler
        return () => { show = null }
      }
    }
    const onRestoreApplied = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          canRestore
          onRestoreApplied={onRestoreApplied}
        />
      )
      await flushPromises()
    })

    expect(api.record).toHaveBeenCalledWith({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      sourceRevision: 0,
      files: { '/workspace/main.typ': '= Current\n' }
    })

    await act(async () => {
      show?.()
      await flushPromises()
    })

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Version History')
    expect(api.list).toHaveBeenCalledWith('/workspace')
    expect(api.read).toHaveBeenCalledWith({ rootPath: '/workspace', id: entry.id })
    const restoreButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent?.includes('Restore this version')
    )
    expect(restoreButton).toBeDefined()

    let completeCheckpoint!: (entry: WorkspaceHistoryEntry) => void
    vi.mocked(api.record).mockImplementationOnce(() => new Promise((resolve) => { completeCheckpoint = resolve }))
    act(() => restoreButton?.click())
    expect(api.record).toHaveBeenLastCalledWith(expect.objectContaining({
      mode: 'checkpoint', files: { '/workspace/main.typ': '= Current\n' }
    }))
    expect(sourceRuntime.repository.getModel(workspace.mainFilePath).getValue()).toBe('= Current\n')
    if (action === 'cancel') act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await act(async () => { completeCheckpoint({ ...entry, checkpoint: true }); await flushPromises() })
    if (action === 'cancel') {
      expect(sourceRuntime.repository.getModel(workspace.mainFilePath).getValue()).toBe('= Current\n')
      expect(onRestoreApplied).not.toHaveBeenCalled()
      return
    }

    expect(sourceRuntime.repository.getModel(workspace.mainFilePath).getValue())
      .toBe('= Previous\n')
    expect(onRestoreApplied).toHaveBeenCalledOnce()
    await expect(sourceRuntime.repository.undo(workspace.mainFilePath)).resolves.toMatchObject({
      status: 'applied'
    })
    expect(sourceRuntime.repository.getModel(workspace.mainFilePath).getValue())
      .toBe('= Current\n')
  })

  test('flushes the last pending revision before switching workspace roots', async () => {
    const first = {
      ...createWorkspaceState({
        rootPath: '/first',
        mainFilePath: '/first/main.typ',
        files: { '/first/main.typ': '= Pending\n' }
      }),
      sourceRevision: 1
    }
    const second = createWorkspaceState({
      rootPath: '/second',
      mainFilePath: '/second/main.typ',
      files: { '/second/main.typ': '= Second\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace: first })
    sourceRuntimes.push(sourceRuntime)
    const api = createEmptyHistoryApi()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={first}
          repository={sourceRuntime.repository}
          available
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })
    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={second}
          repository={sourceRuntime.repository}
          available
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    expect(api.record).toHaveBeenCalledWith(expect.objectContaining({
      rootPath: '/first',
      sourceRevision: 1,
      files: { '/first/main.typ': '= Pending\n' }
    }))
    expect(api.record).toHaveBeenCalledWith(expect.objectContaining({
      rootPath: '/second',
      sourceRevision: 0
    }))
  })

  test('records immediately when a missing file needs a recovery snapshot', async () => {
    vi.useFakeTimers()
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        files: { '/workspace/main.typ': '= Preserved\n' }
      }),
      sourceRevision: 4
    }
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const api = createEmptyHistoryApi()
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          recoveryRequired
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    expect(api.record).toHaveBeenCalledWith(expect.objectContaining({
      sourceRevision: 4,
      files: { '/workspace/main.typ': '= Preserved\n' }
    }))
  })

  test('defaults to real rendered previews and keeps source diff selectable', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current workspace\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const version = createVisualHistoryVersion({
      beforeSource:
        '= Stable\n\nOne.\nTwo.\nThree.\nFour.\nOld body.\nTail.\n',
      afterSource:
        '= Stable\n\nOne.\nTwo.\nThree.\nFour.\nNew body.\nTail.\n'
    })
    const api = createHistoryApi(version)
    const documentIntelligence = createVisualHistoryProvider({
      pageCount: 3,
      boxPageIndex: 1
    })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          documentIntelligence={documentIntelligence}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          openRequest={{ id: 1, target: null }}
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    expect(document.querySelector('[data-testid="history-visual-diff"]')).not.toBeNull()
    expect(document.querySelectorAll('[data-testid^="history-visual-diff-page-"]'))
      .toHaveLength(2)
    expect([...document.querySelectorAll(
      '[data-testid^="history-visual-diff-page-"]'
    )].every((page) => page.getAttribute('data-page-index') === '1')).toBe(true)
    expect(document.querySelector('[data-testid="history-visual-diff-box-before"]'))
      .not.toBeNull()
    expect(document.querySelector('[data-testid="history-visual-diff-box-after"]'))
      .not.toBeNull()

    // Monaco's happy-dom clipboard listener rejects a cancelled deferred
    // promise when a later click reaches document.body.
    container.addEventListener('click', (event) => event.stopPropagation())
    const showAllPagesButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Show all pages'
    )
    act(() => showAllPagesButton?.click())
    expect(document.querySelectorAll('[data-testid^="history-visual-diff-page-"]'))
      .toHaveLength(6)
    expect(showAllPagesButton?.textContent).toContain('Show changed pages only')

    const sourceDiffButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Source diff'
    )
    act(() => sourceDiffButton?.click())
    expect(document.querySelector('[data-testid="history-visual-diff"]')).toBeNull()
    expect(document.querySelector('.workspaceHistoryDiff')?.textContent).toContain('Old body.')
    expect(document.querySelector('.workspaceHistoryDiff')?.textContent).toContain('New body.')
    expect(document.querySelector('.workspaceHistoryDiff')?.textContent)
      .not.toContain('= Stable')

    const showFullFileButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Show full file'
    )
    act(() => showFullFileButton?.click())
    expect(document.querySelector('.workspaceHistoryDiff')?.textContent)
      .toContain('= Stable')
    expect(showFullFileButton?.textContent).toContain('Show changes only')

    const visualDiffButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Visual diff'
    )
    act(() => visualDiffButton?.click())
    expect(document.querySelector('[data-testid="history-visual-diff"]')).not.toBeNull()
  })

  test('locks source diff when no changed range maps to the rendered document', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Current workspace\n' }
    })
    const sourceRuntime = new EditorSourceRuntime({ workspace })
    sourceRuntimes.push(sourceRuntime)
    const version = createVisualHistoryVersion({
      beforeSource: '#set text(size: 10pt)\n',
      afterSource: '#set text(size: 11pt)\n'
    })
    const api = createHistoryApi(version)
    const documentIntelligence = createVisualHistoryProvider({
      nodes: false,
      boxes: false
    })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceHistoryRuntime
          api={api}
          documentIntelligence={documentIntelligence}
          workspace={workspace}
          repository={sourceRuntime.repository}
          available
          openRequest={{ id: 1, target: null }}
          canRestore
          onRestoreApplied={() => undefined}
        />
      )
      await flushPromises()
    })

    const visualDiffButton = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Visual diff'
    )
    expect(visualDiffButton?.disabled).toBe(true)
    expect(document.querySelector('.workspaceHistoryDiff')).not.toBeNull()
    expect(document.querySelector('[data-testid="history-visual-diff"]')).toBeNull()
    expect(document.querySelector('.workspaceHistoryViewReason')?.textContent)
      .toContain('No visible document regions could be mapped')
  })
})

function createEmptyHistoryApi(): WorkspaceHistoryApi & { record: ReturnType<typeof vi.fn> } {
  return {
    record: vi.fn().mockResolvedValue(null),
    list: vi.fn().mockResolvedValue([]),
    read: vi.fn().mockResolvedValue(null),
    onShow: () => () => undefined
  }
}

function createHistoryApi(
  version: WorkspaceHistoryVersion
): WorkspaceHistoryApi & { record: ReturnType<typeof vi.fn> } {
  return {
    record: vi.fn().mockResolvedValue(null),
    list: vi.fn().mockResolvedValue([version.entry]),
    read: vi.fn().mockResolvedValue(version),
    onShow: () => () => undefined
  }
}

function createVisualHistoryVersion({
  beforeSource,
  afterSource
}: {
  beforeSource: string
  afterSource: string
}): WorkspaceHistoryVersion {
  const path = '/workspace/main.typ'
  return {
    entry: {
      id: '2000-bbbbbbbbbbbb',
      createdAt: 2_000,
      updatedAt: 2_000,
      sourceRevision: 2,
      mainFilePath: path,
      contentHash: 'b'.repeat(64),
      changes: [{
        path,
        kind: 'modified',
        addedLines: 2,
        removedLines: 2
      }]
    },
    files: { [path]: afterSource },
    previousFiles: { [path]: beforeSource }
  }
}

type VisualHistoryProvider = Pick<
  TylinaApi['documentIntelligence'],
  'compileToSvgPages' | 'documentNodes' | 'renderedSelectionBoxesForSourceRanges'
>

function createVisualHistoryProvider({
  nodes = true,
  boxes = true,
  pageCount = 1,
  boxPageIndex = 0
}: {
  nodes?: boolean
  boxes?: boolean
  pageCount?: number
  boxPageIndex?: number
} = {}): VisualHistoryProvider {
  return {
    compileToSvgPages: vi.fn(async ({ workspace }) => {
      const source = workspace.files[workspace.mainFilePath]?.contents ?? ''
      return Array.from({ length: pageCount }, (_, pageIndex) => ({
        pageIndex,
        pageSize: { width: 320, height: 220 },
        pageOffset: { x: 0, y: pageIndex * 220 },
        svg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220">' +
          `<text>${pageIndex}:${source}</text></svg>`
      }))
    }),
    documentNodes: vi.fn(async ({ workspace, filePath }) => {
      if (!nodes) return []
      const source = workspace.files[filePath]?.contents
      if (!source) return []
      return [createDocumentNode(source, filePath)]
    }),
    renderedSelectionBoxesForSourceRanges: vi.fn(async ({
      ranges
    }: {
      ranges: Array<unknown>
    }) =>
      ranges.map((_, index) => boxes
        ? [{
            pageIndex: boxPageIndex,
            x: 24,
            y: 28 + index * 36,
            width: 180,
            height: 24
          }]
        : [])
    )
  }
}

function createDocumentNode(source: string, filePath: string): DocumentNode {
  return {
    id: `paragraph:${source.length}`,
    sourceRevision: 0,
    moveScope: 'root',
    kind: 'paragraph',
    preview: source.trim(),
    range: {
      filePath,
      start: { path: filePath, offset: 0, line: 0, column: 0 },
      end: {
        path: filePath,
        offset: source.length,
        line: source.split('\n').length - 1,
        column: 0
      }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 12; index += 1) {
    await Promise.resolve()
  }
}
