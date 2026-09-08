import type { GitObject, GitRepositoryState } from '@tylina/repository'
import type { WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import type {
  PersistedWorkspaceRecord, PersistedWorkspaceSession, PersistedRecentEntry,
  WorkspaceSessionSaveRequest, WorkspaceSessionSaveResult, WorkspaceSaveRequest, WorkspaceSaveResult,
  WorkspaceFolderChangedEvent
} from '@tylina/editor-host/workspace-persistence'
import { WORKSPACE_RECENT_ENTRY_LIMIT } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceDatabase, WorkspaceTransaction } from './database'
import { conflictingPaths, mergeWorkspaceChanges, validateWorkspace } from './model'

export class BrowserWorkspaceStore {
  private readonly channel: BroadcastChannel | null
  private readonly listeners = new Set<(event: WorkspaceFolderChangedEvent) => void>()
  private readonly baselines = new Map<string, PersistedWorkspaceRecord>()
  private watchRoot: string | null = null

  constructor(readonly database: BrowserWorkspaceDatabase, channelName: string,
    private readonly onSaved: (workspace: PersistedWorkspaceRecord) => void = () => undefined) {
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName)
    if (this.channel) this.channel.onmessage = ({ data }: MessageEvent<WorkspaceFolderChangedEvent>) => {
      if (data?.rootPath === this.watchRoot) for (const handler of this.listeners) handler(data)
    }
  }

  async read(rootPath: string): Promise<PersistedWorkspaceRecord | null> {
    const workspace = await this.database.readWorkspace(rootPath)
    if (workspace) { validateWorkspace(workspace); this.rememberBaseline(workspace); this.onSaved(workspace) }
    return workspace
  }

  async loadSession(): Promise<PersistedWorkspaceSession | null> {
    return this.database.transaction(async (store) => {
      const session = await store.readSession()
      if (!session) return null
      const workspace = await store.readWorkspace(session.currentWorkspace.workspaceRootPath)
      if (!workspace) return null
      validateWorkspace(workspace)
      this.rememberBaseline(workspace)
      this.onSaved(workspace)
      return {
        version: 1, updatedAt: session.updatedAt, sidebarCollapsed: session.sidebarCollapsed, mode: session.mode,
        currentWorkspaceRootPath: workspace.rootPath, currentRecentEntryKind: session.currentWorkspace.entry.kind,
        activeSourceFilePath: session.currentWorkspace.activeSourceFilePath,
        workspaces: [workspace], recentEntries: session.recentEntries
      }
    })
  }

  async saveSession(request: WorkspaceSessionSaveRequest): Promise<WorkspaceSessionSaveResult> {
    const result = await this.database.transaction(async (store): Promise<WorkspaceSessionSaveResult> => {
      let result: WorkspaceSessionSaveResult = { status: 'metadata-only' }
      if (request.draftWorkspace) {
        const workspace = request.draftWorkspace
        validateWorkspace(workspace)
        const saved = await this.saveWithinTransaction(store, workspace,
          request.draftBaseline ?? this.baselines.get(workspace.rootPath) ?? null)
        if (saved.status === 'conflict') return { status: 'conflict', rootPath: workspace.rootPath }
        if (saved.status !== 'saved') throw new Error('Browser workspace storage is read-only')
        result = saved
      }
      // A lagging tab cannot reintroduce a deleted workspace through its recent list.
      const previous = await store.readSession()
      const recentEntries = await this.mergeRecentEntries(store, request.recentEntries, previous?.recentEntries ?? [])
      const { draftWorkspace: _workspace, draftBaseline: _baseline, ...metadata } = request
      // Main/active file selection is canonical even when no source bytes are dirty.
      // Browser records must retain it across refresh, not only in the recent-entry label.
      if (!request.draftWorkspace) {
        const current = await store.readWorkspace(request.currentWorkspace.workspaceRootPath)
        if (current) {
          const next = { ...current, mainFilePath: request.currentWorkspace.entry.mainFilePath,
            activeSourceFilePath: request.currentWorkspace.activeSourceFilePath,
            documentFileNavigationPolicy: request.currentWorkspace.entry.documentFileNavigationPolicy }
          validateWorkspace(next)
          if (current.mainFilePath !== next.mainFilePath || current.activeSourceFilePath !== next.activeSourceFilePath ||
            JSON.stringify(current.documentFileNavigationPolicy) !== JSON.stringify(next.documentFileNavigationPolicy)) {
            store.writeWorkspace(next)
          }
        }
      }
      store.writeSession({ ...metadata, recentEntries })
      return result
    })
    if (result.status === 'saved') this.didSave(result.workspace)
    return result
  }

  async saveWorkspace({ workspace, baseline }: WorkspaceSaveRequest): Promise<WorkspaceSaveResult> {
    validateWorkspace(workspace)
    const result = await this.database.transaction((store) => this.saveWithinTransaction(store, workspace, baseline))
    if (result.status === 'saved') this.didSave(result.workspace)
    return result
  }

  async create(workspace: PersistedWorkspaceRecord, address?: WorkspaceAddressRecord, git?: { state: GitRepositoryState; objects: GitObject[] }): Promise<PersistedWorkspaceRecord> {
    validateWorkspace(workspace)
    await this.database.transaction(async (store) => {
      if (await store.readWorkspace(workspace.rootPath)) throw new Error('The workspace already exists')
      if (address) {
        if (address.rootPath !== workspace.rootPath) throw new Error('Workspace identity mismatch')
        store.writeAddress(address)
      }
      if (git) {
        store.writeGit(git.state)
        git.objects.forEach((object) => store.writeGitObject(workspace.rootPath, object))
      }
      store.writeWorkspace(workspace)
    })
    this.didSave(workspace)
    return workspace
  }

  async mutate(rootPath: string, update: (workspace: PersistedWorkspaceRecord) => PersistedWorkspaceRecord): Promise<PersistedWorkspaceRecord> {
    const next = await this.database.transaction(async (store) => {
      const current = await store.readWorkspace(rootPath)
      if (!current) throw new Error('The workspace no longer exists')
      const next = update(current)
      validateWorkspace(next)
      store.writeWorkspace(next)
      return next
    })
    this.didSave(next)
    return next
  }

  async deleteRecent(entry: PersistedRecentEntry, options?: { deleteContents: boolean }) {
    await this.database.transaction(async (store) => {
      if (entry.kind === 'untitled' || options?.deleteContents) store.removeWorkspace(entry.rootPath)
      const session = await store.readSession()
      if (session) store.writeSession({ ...session, recentEntries: session.recentEntries.filter((item) => item.rootPath !== entry.rootPath) })
    })
    this.baselines.delete(entry.rootPath)
    this.channel?.postMessage({ rootPath: entry.rootPath })
  }

  async renameRecent(entry: PersistedRecentEntry, name: string): Promise<PersistedRecentEntry> {
    const label = name.trim()
    if (!label || label.length > 255) throw new Error('Use a name between 1 and 255 characters')
    const next = { ...entry, label, updatedAt: Date.now() }
    await this.database.transaction(async (store) => {
      const session = await store.readSession()
      if (session) store.writeSession({ ...session,
        currentWorkspace: session.currentWorkspace.workspaceRootPath === entry.rootPath
          ? { ...session.currentWorkspace, entry: next } : session.currentWorkspace,
        recentEntries: session.recentEntries.map((item) => item.rootPath === entry.rootPath ? next : item)
      })
    })
    return next
  }

  notifyExternalChange(event: WorkspaceFolderChangedEvent) {
    if (this.watchRoot === event.rootPath) for (const handler of this.listeners) handler(event)
    this.channel?.postMessage(event)
  }

  watch(rootPath: string | null) { this.watchRoot = rootPath }
  subscribe(handler: (event: WorkspaceFolderChangedEvent) => void) {
    this.listeners.add(handler)
    return () => { this.listeners.delete(handler) }
  }
  dispose() { this.channel?.close(); this.listeners.clear(); this.baselines.clear(); this.database.close() }

  private async saveWithinTransaction(
    store: WorkspaceTransaction, workspace: PersistedWorkspaceRecord, baseline: PersistedWorkspaceRecord | null
  ): Promise<WorkspaceSaveResult> {
    const current = await store.readWorkspace(workspace.rootPath)
    if (!current && baseline) return { status: 'conflict', paths: [workspace.rootPath] }
    if (current && !baseline) {
      const paths = conflictingPaths(current, workspace)
      if (paths.length) return { status: 'conflict', paths }
    }
    const merged = current && baseline ? mergeWorkspaceChanges(current, baseline, workspace) : { workspace, conflicts: [] }
    if (merged.conflicts.length) return { status: 'conflict', paths: merged.conflicts }
    const next = { ...merged.workspace, rootAccess: 'memory' as const, diskRevision: crypto.randomUUID() }
    store.writeWorkspace(next)
    return { status: 'saved', workspace: next }
  }

  private rememberBaseline(workspace: PersistedWorkspaceRecord) {
    this.baselines.delete(workspace.rootPath)
    this.baselines.set(workspace.rootPath, workspace)
    while (this.baselines.size > 2) this.baselines.delete(this.baselines.keys().next().value!)
  }

  private didSave(workspace: PersistedWorkspaceRecord) {
    this.rememberBaseline(workspace)
    this.onSaved(workspace)
    this.channel?.postMessage({ rootPath: workspace.rootPath })
  }

  private async mergeRecentEntries(store: WorkspaceTransaction, ...lists: PersistedRecentEntry[][]) {
    const entries = new Map<string, PersistedRecentEntry>()
    for (const entry of lists.flat().sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (entries.has(entry.rootPath)) continue
      if (await store.hasWorkspace(entry.rootPath)) entries.set(entry.rootPath, entry)
      if (entries.size >= WORKSPACE_RECENT_ENTRY_LIMIT) break
    }
    return [...entries.values()]
  }
}
