import { isLightweightCheckout, type createRemoteWorkspaceFiles } from './remote-files'
import { workspaceLinkAddress, type WorkspaceLinksApi, type WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { parseWorkspaceAddress, writeWorkspaceAddress, repositoryWorkspaceKey, repositoryShareAddress, type WorkspaceAddress, type WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import { createWorkspacePathRelative, createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { RepositoryReader, parseRepositoryLocation, initializeGit, gitObject } from '@tylina/repository'
import { createEvent } from '../events'
import type { createBrowserLifecycle } from '../lifecycle'
import type { createBrowserMenus } from '../menus'
import type { BrowserWorkspaceStore } from './store'
import { recentEntry } from './importing'
import { addFiles, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT, FILE_SIZE_LIMIT } from './bytes'

export function createBrowserWorkspaceLinks(store: BrowserWorkspaceStore, lifecycle: ReturnType<typeof createBrowserLifecycle>, menus: ReturnType<typeof createBrowserMenus>, client = new RepositoryReader(), remoteFiles?: ReturnType<typeof createRemoteWorkspaceFiles>) {
  const show = createEvent<'open' | 'share'>()
  const progress = createEvent<{ id: string; completed: number; total: number; finished?: boolean }>()
  let pending: { id: string; abort: AbortController } | null = null
  let applying = false
  let base = new URL(location.pathname, location.origin)
  let previousLocation = JSON.stringify(lifecycle.location())
  const unsubscribe = lifecycle.subscribe(() => {
    const next = JSON.stringify(lifecycle.location())
    if (next !== previousLocation && !applying) pending?.abort.abort()
    previousLocation = next
  })
  const identity = (rootPath: string) => store.database.readAddress(rootPath)
  const currentAddress = async (remote: boolean): Promise<WorkspaceAddress | null> => {
    const current = lifecycle.location()
    if (!current) return null
    const address = await identity(current.rootPath)
    if (!address) return null
    const relative = (path: string | null) => path === null ? null : createWorkspacePathRelative({ rootPath: current.rootPath, path })
    const display = menus.getState().displayState
    return {
      target: remote && address.checkout ? { kind: 'repository', url: address.checkout.url, ref: address.checkout.ref, provider: address.checkout.provider } : { kind: 'local', id: address.id },
      directory: address.checkout?.directory, dependenciesOnly: address.checkout?.dependenciesOnly,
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
    address.dependenciesOnly ??= true
    const target = address.target
    const { location, provider } = parseRepositoryLocation(target.url, target.provider)
    if (target.ref && !location.tail) {
      const existing = await store.database.findAddress('remoteKey', repositoryWorkspaceKey(location.url, target.ref, provider, address.directory, address.dependenciesOnly))
      if (existing) return existing
    }
    const resolved = await client.resolve({ url: target.url, provider, ref: target.ref, main: address.main ?? undefined }, signal)
    const { revision } = resolved
    address.directory ??= revision.directory
    if (address.main === undefined && revision.main) {
      address.main = address.directory ? createWorkspacePathRelative({ rootPath: `/${address.directory}`, path: `/${revision.main}` }) ?? undefined : revision.main
      if (address.directory && !address.main) throw new Error('The linked main file is outside the workspace subdirectory')
    }
    const key = repositoryWorkspaceKey(revision.location.url, revision.ref, provider, address.directory, address.dependenciesOnly)
    const cached = await store.database.findAddress('remoteKey', key)
    if (cached) return cached
    const result = await client.checkout(resolved, { files: WORKSPACE_FILE_LIMIT, fileBytes: FILE_SIZE_LIMIT, totalBytes: WORKSPACE_SIZE_LIMIT, directory: address.directory, dependenciesOnly: address.dependenciesOnly, main: address.main ?? undefined }, signal,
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
    const objects = await Promise.all(result.files.map((file) => gitObject('blob', file.bytes)))
    signal.throwIfAborted()
    try { await store.create(workspace, record, { state: initializeGit(rootPath, isLightweightCheckout(result.checkout) ? null : result.checkout), objects }) }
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
      if (address.main) await remoteFiles?.read(record.rootPath, [createWorkspacePathChild({ rootPath: record.rootPath, relativePath: address.main })], operation.abort.signal)
      const workspace = await store.database.readWorkspace(record.rootPath)
      if (!workspace) throw new Error('This workspace no longer exists')
      const entry = (await store.database.readSession())?.recentEntries.find((entry) => entry.rootPath === record.rootPath)
        ?? recentEntry(workspace, record.checkout ? `${new URL(record.checkout.url).pathname.slice(1)} · ${record.checkout.ref}` : undefined)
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
    show: show.emit, onShow: show.subscribe, onProgress: progress.subscribe,
    async open(request: WorkspaceLinkOpenRequest) {
      const url = new URL(request.url)
      const address = url.origin === base.origin ? parseWorkspaceAddress(url) : null
      return openAddress(workspaceLinkAddress(request, address), request.id)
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
    dispose() { pending?.abort.abort(); unsubscribe(); show.clear(); progress.clear() }
  }
}
