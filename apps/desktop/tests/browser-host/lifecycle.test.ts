// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest'
import { createBrowserLifecycle } from '../../../../packages/browser-host/src/lifecycle'
import { createWorkspaceOpening } from '../../../../packages/editor/src/workspace/workspace-opening'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'

function result(rootPath: string): PersistedWorkspaceOpenResult {
  const mainFilePath = `${rootPath}/main.typ`
  return { workspace: { rootPath, mainFilePath, activeSourceFilePath: mainFilePath,
    files: { [mainFilePath]: { path: mainFilePath, contents: rootPath } }, resources: {} },
    recentEntry: { kind: 'workspace', rootPath, mainFilePath, label: rootPath, updatedAt: 0 } }
}

test('cancelling a host request while the shared editor saves prevents the late switch', async () => {
  const lifecycle = createBrowserLifecycle(() => undefined)
  const current = result('/current').workspace
  const target = result('/target')
  let release!: (value: boolean) => void
  const saving = new Promise<boolean>((resolve) => { release = resolve })
  const prepare = vi.fn(() => saving)
  const apply = vi.fn()
  const opening = createWorkspaceOpening(() => ({ current: () => current, currentKind: () => 'workspace',
    canNavigate: () => true, prepare, apply, navigate: () => true }))
  lifecycle.api.onOpenWorkspace!(() => opening.open(() => target))
  lifecycle.api.onCancelWorkspaceOpen!(opening.invalidate)
  lifecycle.api.updateWorkspaceState!(current)
  lifecycle.api.readyForOpenTypstPaths()
  const abort = new AbortController()
  try {
    const pending = lifecycle.openWorkspace({ entry: target.recentEntry }, abort.signal)
    await vi.waitFor(() => expect(prepare).toHaveBeenCalled())
    abort.abort()
    release(true)
    expect(await pending).toBe(false)
    expect(apply).not.toHaveBeenCalled()
  } finally { release(false); lifecycle.dispose() }
})

test('disposing the host rejects a pending workspace acknowledgment immediately', async () => {
  const lifecycle = createBrowserLifecycle(() => undefined)
  lifecycle.api.onOpenWorkspace!(async () => true)
  lifecycle.api.updateWorkspaceState!(result('/current').workspace)
  lifecycle.api.readyForOpenTypstPaths()
  const pending = lifecycle.openWorkspace({ entry: result('/target').recentEntry })
  const rejection = expect(pending).rejects.toThrow('closed')
  await Promise.resolve()
  lifecycle.dispose()
  await rejection
})
