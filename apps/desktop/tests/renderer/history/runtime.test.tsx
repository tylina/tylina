// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '../../../src/shared/workspace-history'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { WorkspaceHistoryRuntime } from '../../../src/renderer/src/history/runtime'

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
          openRequestId={0}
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
          openRequestId={1}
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

  test('records canonical source, opens from the menu event, and restores through Monaco', async () => {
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

    act(() => restoreButton?.click())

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
})

function createEmptyHistoryApi(): WorkspaceHistoryApi & { record: ReturnType<typeof vi.fn> } {
  return {
    record: vi.fn().mockResolvedValue(null),
    list: vi.fn().mockResolvedValue([]),
    read: vi.fn().mockResolvedValue(null),
    onShow: () => () => undefined
  }
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}
