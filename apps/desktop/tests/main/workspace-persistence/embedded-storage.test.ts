import { describe, expect, it } from 'vitest'
import { createCallbackWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/callback-database'
import { readEmbeddedWorkspace, writeEmbeddedWorkspace } from '../../../../../packages/browser-host/src/workspace/embedding'

describe('host-owned embedded workspace transactions', () => {
  const input = () => ({ name: '笔记', mainFile: '中文 #? %25.typ',
    files: { '中文 #? %25.typ': 'First.' }, resources: { 'data/ascii.txt': new TextEncoder().encode('still bytes') } })

  it('exposes the file picker when the host has not selected a main file', () => {
    const { session } = readEmbeddedWorkspace({ ...input(), mainFile: null })
    expect(session.sidebarCollapsed).toBe(false)
    expect(session.currentWorkspace.entry.label).toBe('笔记')
  })

  it('preserves explicit resources, Unicode paths, and rejects escaping paths', () => {
    const initial = input()
    const { workspace } = readEmbeddedWorkspace(initial)
    const restored = writeEmbeddedWorkspace(workspace, initial.name)
    expect(restored.files).toEqual(initial.files)
    expect(restored.resources).toEqual(initial.resources)
    expect(() => readEmbeddedWorkspace({ ...initial, files: { '../escape.typ': '' } })).toThrow('relative path')
    expect(() => readEmbeddedWorkspace({ ...initial, resources: { '中文 #? %25.typ': new Uint8Array([0]) } })).toThrow('conflicts')
  })

  it('publishes only acknowledged writes and serializes recovery after a rejected save', async () => {
    const initial = readEmbeddedWorkspace(input())
    let fail = true
    const seen: string[] = []
    const db = createCallbackWorkspaceDatabase({ ...initial, async onSave(workspace) {
      seen.push(workspace.files[workspace.mainFilePath!].contents)
      if (fail) throw new Error('Host rejected the write')
    } })
    const update = (source: string) => db.transaction(async (store) => {
      const workspace = (await store.readWorkspace(initial.workspace.rootPath))!
      workspace.files[workspace.mainFilePath!].contents = source
      store.writeWorkspace(workspace)
    })
    await expect(update('Failed.')).rejects.toThrow('Host rejected')
    expect((await db.readWorkspace(initial.workspace.rootPath))!.files[initial.workspace.mainFilePath!].contents).toBe('First.')
    fail = false
    await Promise.all([update('Second.'), update('Third.')])
    expect(seen).toEqual(['Failed.', 'Second.', 'Third.'])
    expect((await db.readWorkspace(initial.workspace.rootPath))!.files[initial.workspace.mainFilePath!].contents).toBe('Third.')
    db.close()
    await expect(update('After disposal.')).rejects.toThrow('disposed')
  })
})
