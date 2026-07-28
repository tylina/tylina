// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../src/shared/workspace-persistence'
import {
  useWorkspaceDurability,
  type WorkspaceDurabilityController
} from '../../../src/renderer/src/workspace/use-workspace-durability'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  vi.useRealTimers()
})

describe('workspace durability', () => {
  test('suspends autosave while missing and restores only through explicit Save', async () => {
    vi.useFakeTimers()
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Edited while missing')
    const restoreWorkspaceMainFile = vi.fn().mockResolvedValue({
      status: 'restored',
      workspace: current
    })
    const saveWorkspace = vi.fn()
    const onMainFileRestored = vi.fn()
    const api = {
      restoreWorkspaceMainFile,
      saveWorkspace
    } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = { current: baseline }
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api,
        enabled: true,
        workspace: current,
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => controllerRef.current?.markMainFileMissing(current.mainFilePath!))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })

    expect(controllerRef.current?.issue).toEqual({
      kind: 'missing',
      paths: [current.mainFilePath]
    })
    expect(saveWorkspace).not.toHaveBeenCalled()
    expect(await controllerRef.current?.prepareWorkspaceSwitch(vi.fn())).toBe(false)
    expect(restoreWorkspaceMainFile).not.toHaveBeenCalled()

    await act(async () => {
      expect(await controllerRef.current?.save()).toBe(true)
    })

    expect(restoreWorkspaceMainFile).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ rootPath: current.rootPath }),
      baseline: expect.objectContaining({ rootPath: baseline.rootPath }),
      scope: 'file'
    })
    expect(onMainFileRestored).toHaveBeenCalledWith(current.rootPath)
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toEqual(current)
  })

  test('keeps a newer missing state when an older autosave resolves late', async () => {
    vi.useFakeTimers()
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Edited')
    let resolveSave: ((value: {
      status: 'conflict'
      paths: string[]
    }) => void) | null = null
    const saveWorkspace = vi.fn(() => new Promise((resolve) => {
      resolveSave = resolve
    }))
    const api = {
      saveWorkspace
    } as unknown as WorkspacePersistenceApi
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api,
        enabled: true,
        workspace: current,
        recentEntry: createRecentEntry(),
        diskWorkspaceRef: { current: baseline },
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(saveWorkspace).toHaveBeenCalledOnce()

    await act(async () => {
      controllerRef.current?.markMainFileMissing(current.mainFilePath!)
      resolveSave?.({
        status: 'conflict',
        paths: [current.mainFilePath!]
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(controllerRef.current?.issue).toEqual({
      kind: 'missing',
      paths: [current.mainFilePath]
    })
  })

  test('uses a recovered in-memory workspace as the missing-file baseline', async () => {
    const current = createWorkspace('Recovered from history')
    const diskWorkspaceRef: { current: PersistedWorkspaceRecord | null } = {
      current: null
    }
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi,
        enabled: true,
        workspace: current,
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      controllerRef.current?.markMainFileMissing(current.mainFilePath!)
    })

    expect(diskWorkspaceRef.current).toBe(current)
    expect(controllerRef.current?.issue?.kind).toBe('missing')
  })
})

function createWorkspace(contents: string): PersistedWorkspaceRecord {
  const rootPath = '/workspace'
  const mainFilePath = `${rootPath}/main.typ`
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: {
      [mainFilePath]: { path: mainFilePath, contents }
    },
    resources: {}
  }
}

function createRecentEntry(): PersistedRecentEntry {
  return {
    kind: 'file',
    rootPath: '/workspace/main.typ',
    mainFilePath: '/workspace/main.typ',
    label: 'main.typ',
    updatedAt: 1
  }
}
