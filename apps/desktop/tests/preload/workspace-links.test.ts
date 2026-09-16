import { expect, test, vi } from 'vitest'
import type { IpcRenderer } from 'electron'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import { WORKSPACE_LINK_CHANNELS } from '@tylina/editor-host/workspace-links'
import { createWorkspaceOpening } from '../../../../packages/editor/src/workspace/workspace-opening'
import { createWorkspaceLinksPreload } from '../../src/preload/workspace-links'

vi.mock('electron', () => ({ ipcRenderer: {} }))
const entry = (root: string): PersistedWorkspaceOpenResult => ({ recentEntry: {
  kind: 'workspace', rootPath: root, mainFilePath: `${root}/main.typ`, label: root, updatedAt: 0
}, workspace: { rootPath: root, mainFilePath: `${root}/main.typ`, activeSourceFilePath: `${root}/main.typ`,
  files: { [`${root}/main.typ`]: { path: `${root}/main.typ`, contents: 'Original' } }, resources: {} } })
function setup() {
  let finish!: (value: unknown) => void
  const clone = new Promise((resolve) => { finish = resolve })
  const ipc = { invoke: vi.fn((channel: string) => channel === WORKSPACE_LINK_CHANNELS.open ? clone : Promise.resolve()),
    on: vi.fn(), removeListener: vi.fn() }
  const links = createWorkspaceLinksPreload(ipc as unknown as IpcRenderer)
  let current = entry('/initial').workspace
  const prepare = vi.fn(async () => true)
  const apply = vi.fn((result: PersistedWorkspaceOpenResult) => { current = result.workspace })
  const opening = createWorkspaceOpening(() => ({ current: () => current, currentKind: () => 'workspace',
    sourceRevision: () => 0, prepare, canNavigate: () => true, apply, navigate: () => true }))
  links.lifecycle.onOpenWorkspace!((location, load = undefined) => opening.open(load!, location))
  links.lifecycle.onCancelWorkspaceOpen!(opening.invalidate)
  return { links, ipc, finish, prepare, apply, opening }
}
const request = { id: 'clone', url: 'https://github.com/test/project' }

test('a later workspace choice wins over a slow clone', async () => {
  const h = setup()
  const pending = h.links.api.open(request)
  await h.opening.open(() => entry('/later'))
  h.finish({ result: entry('/cloned'), main: 'main.typ', view: 'split' })
  expect(await pending).toBe(false)
  expect(h.apply).toHaveBeenCalledTimes(1)
  expect(h.apply.mock.calls[0][0].workspace.rootPath).toBe('/later')
  expect(h.ipc.invoke).not.toHaveBeenCalledWith(WORKSPACE_LINK_CHANNELS.view, 'split')
})

test('cancellation invalidates a completed clone before it can replace the document', async () => {
  const h = setup()
  const pending = h.links.api.open(request)
  h.links.api.cancel(request.id)
  h.finish({ result: entry('/cloned') })
  expect(await pending).toBe(false)
  expect(h.apply).not.toHaveBeenCalled()
  expect(h.ipc.invoke).toHaveBeenCalledWith(WORKSPACE_LINK_CHANNELS.cancel, request.id)
})

test('a failed save keeps the current document; a successful open restores the linked view', async () => {
  const failed = setup(); failed.prepare.mockResolvedValue(false)
  const pending = failed.links.api.open(request)
  failed.finish({ result: entry('/cloned') })
  expect(await pending).toBe(false)
  expect(failed.apply).not.toHaveBeenCalled()
  const success = setup()
  const opened = success.links.api.open(request)
  success.finish({ result: entry('/cloned'), main: 'main.typ', view: 'split' })
  expect(await opened).toBe(true)
  expect(success.prepare).toHaveBeenCalledOnce()
  expect(success.ipc.invoke).toHaveBeenCalledWith(WORKSPACE_LINK_CHANNELS.view, 'split')
})
