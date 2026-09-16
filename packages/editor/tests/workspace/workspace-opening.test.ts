import { describe, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceOpening } from '../../src/workspace/workspace-opening'

function workspace(rootPath: string, text = 'original'): PersistedWorkspaceOpenResult {
  const mainFilePath = `${rootPath}/main.typ`
  return { workspace: { rootPath, mainFilePath, activeSourceFilePath: mainFilePath,
    files: { [mainFilePath]: { path: mainFilePath, contents: text } }, resources: {} },
  recentEntry: { kind: 'workspace', rootPath, mainFilePath, label: rootPath, updatedAt: 0 } }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
function setup() {
  let current = workspace('/a').workspace
  const apply = vi.fn((result: PersistedWorkspaceOpenResult) => { current = result.workspace })
  const navigate = vi.fn((_workspace: PersistedWorkspaceOpenResult['workspace']) => true)
  const prepare = vi.fn(async () => true)
  const canNavigate = vi.fn(() => true)
  const currentKind = vi.fn((): 'workspace' | 'file' => 'workspace')
  const opening = createWorkspaceOpening(() => ({
    current: () => current,
    sourceRevision: () => 0,
    currentKind,
    apply,
    navigate,
    prepare,
    canNavigate
  }))
  return { opening, apply, navigate, prepare, canNavigate, currentKind, edit: () => { current = workspace('/a', 'typed during save').workspace } }
}

describe('shared workspace opening', () => {
  test('a single file and its parent workspace retain distinct session scopes', async () => {
    const { opening, apply, navigate } = setup()
    const file = workspace('/a')
    file.recentEntry.kind = 'file'
    expect(await opening.open(() => file)).toBe(true)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })
  test('composition or a source lens beginning during save keeps the draft in its current workspace', async () => {
    const { opening, apply, prepare, canNavigate } = setup()
    prepare.mockImplementationOnce(async () => { canNavigate.mockReturnValue(false); return true })
    expect(await opening.open(() => workspace('/b'))).toBe(false)
    expect(apply).not.toHaveBeenCalled()
  })
  test('materializing a native file retains edits in existing models', async () => {
    const { opening, navigate, edit } = setup()
    edit()
    const loaded = workspace('/a')
    loaded.workspace.files['/a/chapter.typ'] = { path: '/a/chapter.typ', contents: 'Newly materialized' }
    expect(await opening.open(() => loaded, { main: 'chapter.typ' })).toBe(true)
    const result = navigate.mock.calls[0][0]
    expect(result.files['/a/main.typ'].contents).toBe('typed during save')
    expect(result.files['/a/chapter.typ'].contents).toBe('Newly materialized')
  })
  test('a late older load cannot replace a newer navigation', async () => {
    const { opening, apply } = setup()
    const old = deferred<PersistedWorkspaceOpenResult>()
    const first = opening.open(() => old.promise)
    expect(await opening.open(() => workspace('/c'))).toBe(true)
    old.resolve(workspace('/b'))
    expect(await first).toBe(false)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].workspace.rootPath).toBe('/c')
  })
  test('saves edits accepted while the previous save was awaiting I/O', async () => {
    const { opening, apply, prepare, edit } = setup()
    const saving = deferred<boolean>()
    prepare.mockImplementationOnce(() => saving.promise)
    const pending = opening.open(() => workspace('/b'))
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1))
    edit()
    saving.resolve(true)
    expect(await pending).toBe(true)
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(apply).toHaveBeenCalledTimes(1)
  })
  test('save failure and an external session replacement both keep the current document', async () => {
    const { opening, apply, prepare } = setup()
    prepare.mockResolvedValueOnce(false)
    expect(await opening.open(() => workspace('/b'))).toBe(false)
    const load = deferred<PersistedWorkspaceOpenResult>()
    const pending = opening.open(() => load.promise)
    opening.invalidate()
    load.resolve(workspace('/c'))
    expect(await pending).toBe(false)
    expect(apply).not.toHaveBeenCalled()
  })
  test('reopening the current project navigates using live source without replacing history', async () => {
    const { opening, apply, navigate, edit } = setup()
    edit()
    expect(await opening.open(() => workspace('/a', 'stale disk contents'), { file: 'main.typ' })).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    expect(navigate.mock.calls[0][0].files['/a/main.typ'].contents).toBe('typed during save')
  })
  test('invalid main paths reject the request before any document is replaced', async () => {
    const { opening, apply } = setup()
    await expect(opening.open(() => workspace('/b'), { main: '../secret.typ' })).rejects.toThrow()
    await expect(opening.open(() => workspace('/b'), { main: 'missing.typ' })).rejects.toThrow('no editable file')
    expect(apply).not.toHaveBeenCalled()
  })
})
