import type { WorkspaceLinksApi, WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { parseWorkspaceAddress, writeWorkspaceAddress, repositoryWorkspaceKey, repositoryShareAddress, type WorkspaceAddress, type WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import { createWorkspacePathRelative, createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { GitHubRepositoryClient, parseGitHubLocation } from '@tylina/repository'
import { createEvent } from '../events'
import type { createBrowserLifecycle } from '../lifecycle'
import type { createBrowserMenus } from '../menus'
import type { BrowserWorkspaceStore } from './store'
import { recentEntry } from './importing'
import { addFiles, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT, FILE_SIZE_LIMIT } from './bytes'

export function createBrowserWorkspaceLinks(store: BrowserWorkspaceStore, lifecycle: ReturnType<typeof createBrowserLifecycle>, menus: ReturnType<typeof createBrowserMenus>) {
  const show = createEvent<'open' | 'share'>()
  const progress = createEvent<{ id: string; completed: number; total: number; finished?: boolean }>()
  const client = new GitHubRepositoryClient()
  const identities = new Map<string, WorkspaceAddressRecord>()
  let pending: { id: string; abort: AbortController } | null = null
  let applying = false
  let base = new URL(location.pathname, location.origin)
  let previousLocation = JSON.stringify(lifecycle.location())
  const unsubscribe = lifecycle.subscribe(() => {
    const next = JSON.stringify(lifecycle.location())
    if (next !== previousLocation && !applying) pending?.abort.abort()
    previousLocation = next
  })
  const identity = async (rootPath: string) => {
    if (identities.has(rootPath)) return identities.get(rootPath)!
    const address = await store.database.readAddress(rootPath)
    if (address) identities.set(rootPath, address)
    return address
  }
  const currentAddress = async (remote: boolean): Promise<WorkspaceAddress | null> => {
    const current = lifecycle.location()
    if (!current) return null
    const address = await identity(current.rootPath)
    if (!address) return null
    const relative = (path: string | null) => path === null ? null : createWorkspacePathRelative({ rootPath: current.rootPath, path })
    const display = menus.getState().displayState
    return {
      target: remote && address.checkout ? { kind: 'repository', url: address.checkout.url, ref: address.checkout.ref } : { kind: 'local', id: address.id },
      main: relative(current.mainFilePath), file: relative(current.activeSourceFilePath),
      view: display.slidesMode ? 'slides' : display.splitView ? 'split' : 'document'
    }
  }
  const resolve = async (address: WorkspaceAddress, id: string, signal: AbortSignal): Promise<WorkspaceAddressRecord> => {
    if (address.target.kind === 'local') {
      const existing = await store.database.findAddress('id', address.target.id)
      if (!existing) throw new Error('This workspace is not stored in this browser. Open it in the original browser or import its ZIP.')
      return existing
    }
    const target = address.target
    const location = parseGitHubLocation(target.url)
    if (target.ref && !location.tail) {
      const existing = await store.database.findAddress('remoteKey', repositoryWorkspaceKey(location.url, target.ref))
      if (existing) return existing
    }
    const revision = await client.resolve({ url: target.url, ref: target.ref, main: address.main ?? undefined }, signal)
    if (address.main === undefined && revision.main) address.main = revision.main
    const key = repositoryWorkspaceKey(revision.location.url, revision.ref)
    const cached = await store.database.findAddress('remoteKey', key)
    if (cached) return cached
    const result = await client.checkout(revision, { files: WORKSPACE_FILE_LIMIT, fileBytes: FILE_SIZE_LIMIT, totalBytes: WORKSPACE_SIZE_LIMIT }, signal,
      (completed, total) => progress.emit({ id, completed, total }))
    signal.throwIfAborted()
    const rootPath = `/workspaces/${crypto.randomUUID()}`
    const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath: null, activeSourceFilePath: null, files: {}, resources: {}, folders: [] }
    addFiles(workspace, rootPath, result.files)
    const main = createWorkspacePathChild({ rootPath, relativePath: 'main.typ' })
    const typst = Object.keys(workspace.files).filter((path) => path.toLowerCase().endsWith('.typ'))
    workspace.mainFilePath = workspace.files[main] ? main : typst.length === 1 ? typst[0] : null
    workspace.activeSourceFilePath = workspace.mainFilePath
    const record: WorkspaceAddressRecord = { rootPath, id: crypto.randomUUID(), remoteKey: key, checkout: result.checkout }
    try { await store.create(workspace, record) }
    catch (error) {
      // Another tab may finish this checkout first. Its working copy remains authoritative.
      const winner = await store.database.findAddress('remoteKey', key)
      if (winner) return winner
      throw error
    }
    return record
  }
  const openAddress = async (address: WorkspaceAddress, id: string = crypto.randomUUID()): Promise<boolean> => {
    pending?.abort.abort()
    const operation = { id, abort: new AbortController() }
    pending = operation
    progress.emit({ id, completed: 0, total: 0 })
    try {
      const record = await resolve(address, id, operation.abort.signal)
      operation.abort.signal.throwIfAborted()
      const workspace = await store.database.readWorkspace(record.rootPath)
      if (!workspace) throw new Error('This workspace no longer exists')
      const entry = (await store.database.readSession())?.recentEntries.find((entry) => entry.rootPath === record.rootPath)
        ?? recentEntry(workspace, record.checkout ? new URL(record.checkout.url).pathname.slice(1) : undefined)
      operation.abort.signal.throwIfAborted()
      applying = true
      const opened = await lifecycle.openWorkspace({ entry, main: address.main, file: address.file }, operation.abort.signal)
      if (!opened) return false
      if (address.view !== undefined) {
        menus.commands.setSplitView.emit(address.view === 'split')
        menus.commands.setSlidesMode.emit(address.view === 'slides')
      }
      return true
    } catch (error) {
      if (operation.abort.signal.aborted) return false
      throw error
    } finally {
      applying = false
      if (pending === operation) pending = null
      progress.emit({ id, completed: 0, total: 0, finished: true })
    }
  }
  const api: WorkspaceLinksApi = {
    onShow: show.subscribe, onProgress: progress.subscribe,
    async open(request: WorkspaceLinkOpenRequest) {
      const url = new URL(request.url)
      const address = url.origin === base.origin ? parseWorkspaceAddress(url) : null
      return openAddress(address ?? { target: { kind: 'repository', url: request.url, ref: request.ref },
        main: request.main || undefined, view: request.view }, request.id)
    },
    cancel(id) { if (pending?.id === id) pending.abort.abort() },
    async share() {
      if (!await lifecycle.save()) throw new Error('Save the current workspace before creating its link')
      const local = await currentAddress(false)
      if (!local) throw new Error('The workspace is not yet stored')
      let remote = await currentAddress(true)
      if (remote?.target.kind === 'repository') {
        const root = lifecycle.location()!.rootPath
        remote = repositoryShareAddress(remote, (await identity(root))!.checkout!)
      }
      return { local: writeWorkspaceAddress(base, local).href,
        remote: remote?.target.kind === 'repository' ? writeWorkspaceAddress(base, remote).href : undefined }
    }
  }
  return { api, show: show.emit, currentAddress, openAddress, busy: () => pending !== null,
    setBase(url: URL) { base = new URL(url.pathname, url.origin) },
    dispose() { pending?.abort.abort(); unsubscribe(); show.clear(); progress.clear(); identities.clear() }
  }
}
