import { describe, expect, it, vi } from 'vitest'
import { createCallbackWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/callback-database'
import { readEmbeddedWorkspace } from '../../../../../packages/browser-host/src/workspace/embedding'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const input = (contents = 'Original.\r\n') => ({ name: 'Workspace', mainFile: 'main.typ', files: { 'main.typ': contents } })
const setup = (onSave: Parameters<typeof createCallbackWorkspaceDatabase>[0]['onSave'] = vi.fn(async () => ({ revision: 'saved' }))) => {
  const initial = readEmbeddedWorkspace(input())
  const database = createCallbackWorkspaceDatabase({ ...initial, revision: 'opened', onSave })
  const record = (contents: string) => readEmbeddedWorkspace(input(contents), initial.workspace.rootPath).workspace
  const read = () => database.readWorkspace(initial.workspace.rootPath)
  return { database, record, read, initial, onSave }
}

describe('versioned host workspace refresh', () => {
  it('admits external bytes without invoking save or changing the workspace identity', async () => {
    const { database, record, read, initial, onSave } = setup()
    const next = record('外部修改。\r\n')
    const refreshed = await database.refresh(next, { expectedRevision: 'opened', revision: 'external' })
    expect(refreshed.before).toEqual(initial.workspace)
    expect((await read())?.files).toEqual(next.files)
    expect((await read())?.diskRevision).toBeTruthy()
    expect((await read())?.rootPath).toBe(initial.workspace.rootPath)
    expect(onSave).not.toHaveBeenCalled()
    await expect(database.refresh(record('Stale.'), { expectedRevision: 'opened', revision: 'late' })).rejects.toThrow('revision')
    expect((await read())?.files).toEqual(next.files)
    database.close()
    await expect(database.refresh(next, { expectedRevision: 'external', revision: 'closed' })).rejects.toThrow('disposed')
  })

  it('retains editor-owned navigation metadata across a host byte refresh', async () => {
    const initial = readEmbeddedWorkspace(input())
    initial.workspace.documentFileNavigationPolicy = {
      focusFilePath: initial.workspace.mainFilePath,
      visibilityOverrides: {
        [initial.workspace.mainFilePath!]: 'visible'
      }
    }
    const onSave = vi.fn(async () => ({ revision: 'saved' }))
    const database = createCallbackWorkspaceDatabase({
      ...initial,
      revision: 'opened',
      onSave
    })
    const external = readEmbeddedWorkspace(
      input('External bytes.\r\n'),
      initial.workspace.rootPath
    ).workspace

    await database.refresh(external, {
      expectedRevision: 'opened',
      revision: 'external'
    })

    expect((await database.readWorkspace(initial.workspace.rootPath))
      ?.documentFileNavigationPolicy).toEqual(
      initial.workspace.documentFileNavigationPolicy
    )
    expect(onSave).not.toHaveBeenCalled()
    database.close()
  })

  it('keeps navigation-only writes local to the embedding revision', async () => {
    const { database, record, read, initial, onSave } = setup()
    await database.transaction(async (store) => {
      const current = (await store.readWorkspace(initial.workspace.rootPath))!
      store.writeWorkspace({
        ...current,
        diskRevision: 'editor-only',
        documentFileNavigationPolicy: {
          focusFilePath: current.mainFilePath,
          visibilityOverrides: {}
        }
      })
    })

    expect(onSave).not.toHaveBeenCalled()
    expect((await read())?.documentFileNavigationPolicy).toBeDefined()
    await database.refresh(record('External after navigation.'), {
      expectedRevision: 'opened',
      revision: 'external'
    })
    expect(Object.values((await read())!.files)[0].contents)
      .toBe('External after navigation.')
    expect(onSave).not.toHaveBeenCalled()
    database.close()
  })

  it('serializes external admission after an acknowledged save and rejects an obsolete snapshot', async () => {
    let acknowledge!: () => void
    const pending = new Promise<void>((resolve) => { acknowledge = resolve })
    const onSave = vi.fn(async (_workspace: PersistedWorkspaceRecord, _context: { revision?: string }) => { await pending; return { revision: 'saved' } })
    const { database, record, read } = setup(onSave)
    const saving = database.transaction(async (store) => store.writeWorkspace(record('Typed.')))
    const refresh = database.refresh(record('Old external read.'), { expectedRevision: 'opened', revision: 'external' })
    const rejected = expect(refresh).rejects.toThrow('revision')
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(onSave.mock.calls[0]?.[1]).toEqual({ revision: 'opened', removals: { removedFiles: [], removedFolders: [] } })
    acknowledge()
    await saving
    await rejected
    expect(Object.values((await read())!.files)[0].contents).toBe('Typed.')
    await database.refresh(record('New external read.'), { expectedRevision: 'saved', revision: 'external-2' })
    expect(onSave).toHaveBeenCalledOnce()
    database.close()
  })

  it('retains the previous revision after a failed callback and recovers through an external refresh', async () => {
    const onSave = vi.fn(async () => { throw new Error('Storage rejected this edit') })
    const { database, record, read } = setup(onSave)
    await expect(database.transaction(async (store) => store.writeWorkspace(record('Rejected.')))).rejects.toThrow('Storage rejected')
    await database.refresh(record('Current server contents.'), { expectedRevision: 'opened', revision: 'external' })
    expect(Object.values((await read())!.files)[0].contents).toBe('Current server contents.')
    database.close()
  })

  it('requires versioned callbacks and validates an external snapshot before publication', async () => {
    const initial = readEmbeddedWorkspace(input())
    const unversioned = createCallbackWorkspaceDatabase({ ...initial, async onSave() {} })
    await expect(unversioned.refresh(initial.workspace, { expectedRevision: 'opened', revision: 'external' })).rejects.toThrow('versioned')
    unversioned.close()
    const versioned = createCallbackWorkspaceDatabase({ ...initial, revision: 'opened', async onSave() {} })
    await expect(versioned.transaction(async (store) => {
      const changed = structuredClone(initial.workspace)
      changed.files[changed.mainFilePath!].contents = 'Changed.'
      store.writeWorkspace(changed)
    })).rejects.toThrow('revision')
    const invalid = { ...initial.workspace, mainFilePath: initial.workspace.rootPath + '/missing.typ' }
    await expect(versioned.refresh(invalid, { expectedRevision: 'opened', revision: 'external' })).rejects.toThrow()
    await expect(versioned.refresh(initial.workspace, { expectedRevision: 'opened', revision: 'opened' })).rejects.toThrow('revision')
    expect(await versioned.readWorkspace(initial.workspace.rootPath)).toEqual(initial.workspace)
    versioned.close()
  })
})
