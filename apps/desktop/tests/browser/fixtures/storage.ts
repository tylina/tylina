import { openWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/database'
import { BrowserWorkspaceStore } from '../../../../../packages/browser-host/src/workspace/store'
import { createBrowserWorkspacePersistence } from '../../../../../packages/browser-host/src/workspace/persistence'
import { createBrowserWorkspaceSurface } from '../../../../../packages/browser-host/src/workspace/surface'
import { recentEntry } from '../../../../../packages/browser-host/src/workspace/importing'
import { packWorkspace, unpackWorkspace } from '../../../../../packages/browser-host/src/workspace/archive'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function workspace(): PersistedWorkspaceRecord {
  return { rootPath: '/drafts/test', mainFilePath: '/drafts/test/main.typ', activeSourceFilePath: '/drafts/test/main.typ', rootAccess: 'memory',
    files: { '/drafts/test/main.typ': { path: '/drafts/test/main.typ', contents: '#include "chapter.typ"\nHello 中文' },
      '/drafts/test/chapter.typ': { path: '/drafts/test/chapter.typ', contents: 'Chapter' } },
    resources: { '/drafts/test/assets/pixel.png': { path: '/drafts/test/assets/pixel.png', kind: 'image', contentsBase64: 'AAECA/8=' } },
    folders: ['/drafts/test/assets', '/drafts/test/empty'] }
}

function session(draft: PersistedWorkspaceRecord, baseline?: PersistedWorkspaceRecord): WorkspaceSessionSaveRequest {
  return { version: 2, updatedAt: Date.now(), sidebarCollapsed: true, mode: 'split',
    currentWorkspace: { workspaceRootPath: draft.rootPath, activeSourceFilePath: draft.activeSourceFilePath, entry: recentEntry(draft) },
    draftWorkspace: draft, draftBaseline: baseline, recentEntries: [recentEntry(draft)] }
}

export async function verifyStorage() {
  const name = `tylina-test-${crypto.randomUUID()}`
  const db = await openWorkspaceDatabase(name)
  const store = new BrowserWorkspaceStore(db, name)
  const second = new BrowserWorkspaceStore(await openWorkspaceDatabase(name), name)
  try {
    const initial = workspace()
    check((await store.saveSession(session(initial))).status === 'saved', 'Initial draft was not saved')
    const restored = await second.loadSession()
    check(restored?.mode === 'split' && restored.workspaces[0].resources['/drafts/test/assets/pixel.png'].contentsBase64 === 'AAECA/8=', 'Reload changed canonical bytes')
    const baseline = restored.workspaces[0]
    const local = structuredClone(baseline)
    const remote = structuredClone(baseline)
    local.files['/drafts/test/main.typ'].contents += '\nlocal edit'
    remote.files['/drafts/test/chapter.typ'].contents += '\nother tab'
    check((await second.saveWorkspace({ workspace: remote, baseline })).status === 'saved', 'Remote save failed')
    const merged = await store.saveWorkspace({ workspace: local, baseline })
    check(merged.status === 'saved' && merged.workspace.files['/drafts/test/chapter.typ'].contents.endsWith('other tab'), 'Independent tab change was lost')
    const stale = structuredClone(baseline)
    stale.files['/drafts/test/main.typ'].contents = 'conflicting text'
    check((await second.saveWorkspace({ workspace: stale, baseline })).status === 'conflict', 'Concurrent same-file edit did not conflict')
    let aborted = false
    try {
      await db.transaction(async (transaction) => {
        transaction.writeWorkspace(stale)
        throw new Error('Interrupt the transaction before publication')
      })
    } catch { aborted = true }
    check(aborted && (await store.read(initial.rootPath))!.files['/drafts/test/main.typ'].contents.endsWith('local edit'), 'Aborted transaction changed saved source')
    second.watch(initial.rootPath)
    const notification = new Promise<void>((resolve) => { const stop = second.subscribe(() => { stop(); resolve() }) })
    await store.mutate(initial.rootPath, (workspace) => { workspace.files['/drafts/test/chapter.typ'].contents += '\nwatch'; return workspace })
    await notification
    await store.deleteRecent(recentEntry(initial))
    check((await second.saveSession(session(stale, baseline))).status === 'conflict', 'Deleted draft was recreated by a stale tab')
    return { restored: true, merged: true, conflicted: true, atomicAbort: true, watched: true, deletionProtected: true }
  } finally { store.dispose(); second.dispose(); indexedDB.deleteDatabase(name) }
}

export async function verifyFilesAndArchives() {
  const name = `tylina-test-${crypto.randomUUID()}`
  const store = new BrowserWorkspaceStore(await openWorkspaceDatabase(name), name)
  const api = createBrowserWorkspacePersistence(store, createBrowserWorkspaceSurface())
  try {
    await store.create(workspace())
    const renamed = await api.renameWorkspaceEntry({ rootPath: '/drafts/test', currentMainFilePath: '/drafts/test/main.typ', path: '/drafts/test/main.typ', name: '论文.typ' })
    check(renamed?.workspace.mainFilePath === '/drafts/test/论文.typ', 'Main file did not follow rename')
    const moved = await api.moveWorkspaceEntry({ rootPath: '/drafts/test', currentMainFilePath: '/drafts/test/论文.typ', path: '/drafts/test/assets', targetParentPath: '/drafts/test/empty' })
    check(moved?.workspace.resources['/drafts/test/empty/assets/pixel.png']?.contentsBase64 === 'AAECA/8=', 'Folder move changed binary bytes')
    let escaped = false
    try { await api.createWorkspaceEntry({ rootPath: '/drafts/test', currentMainFilePath: '/drafts/test/论文.typ', parentPath: '/drafts/test', name: '../escape.typ', kind: 'file' }) }
    catch { escaped = true }
    check(escaped, 'Workspace accepted a traversal path')
    const current = (await store.read('/drafts/test'))!
    const packed = await packWorkspace(current)
    const unpacked = await unpackWorkspace(packed)
    check(new TextDecoder().decode(unpacked.files.find((file) => file.path === '论文.typ')!.bytes) === current.files['/drafts/test/论文.typ'].contents, 'ZIP changed Unicode source')
    check(unpacked.files.find((file) => file.path === 'empty/assets/pixel.png')!.bytes.join(',') === '0,1,2,3,255', 'ZIP changed binary resource')
    check(unpacked.folders.includes('empty'), 'ZIP lost empty directories')
    let truncated = false
    try { await unpackWorkspace(packed.slice(0, -24)) } catch { truncated = true }
    check(truncated, 'Truncated ZIP was accepted')
    return { renamed: true, moved: true, containment: true, sourceZip: true, binaryZip: true, truncatedRejected: true }
  } finally { store.dispose(); indexedDB.deleteDatabase(name) }
}
