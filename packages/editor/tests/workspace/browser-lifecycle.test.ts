// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest'
import { createBrowserLifecycle } from '../../../browser-host/src/lifecycle'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

test('publishing an initial snapshot does not enable commands before session restoration is ready', () => {
  const lifecycle = createBrowserLifecycle(vi.fn())
  const changed = vi.fn()
  lifecycle.subscribe(changed)
  try {
    lifecycle.api.updateWorkspaceState!({
      rootPath: '/workspaces/a',
      mainFilePath: '/workspaces/a/main.typ',
      files: {},
      resources: {}
    } as PersistedWorkspaceRecord, 0)
    expect(lifecycle.isReady()).toBe(false)
    changed.mockClear()
    lifecycle.api.readyForOpenTypstPaths()
    expect(lifecycle.isReady()).toBe(true)
    expect(changed).toHaveBeenCalledOnce()
  } finally { lifecycle.dispose() }
  expect(lifecycle.isReady()).toBe(false)
})
