import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createBrowserHost } from '@tylina/browser-host'
import { createCallbackWorkspaceDatabase, createEmbeddedWorkspaceFiles, embeddedWorkspaceChangedPaths, readEmbeddedWorkspace, writeEmbeddedWorkspace } from '@tylina/browser-host/embedding'
import { createRemoteBrowserRuntime } from '@tylina/browser-host/remote-runtime'
import { mountEditorWindow } from '@tylina/editor'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddingInitialization, EmbeddingOptions } from '@tylina/embed/types'
import { mountToolbar } from './toolbar'
import helpAssets from 'virtual:tylina-help'

type BrowserHost = Awaited<ReturnType<typeof createBrowserHost>>
type EmbeddedToolSession = Awaited<ReturnType<BrowserHost['agent']['openTools']>>

/** Internal host callbacks; the caller owns transport, authorization and persistence. */
type EmbeddedEditorCarrier = Pick<EmbeddingOptions,
  'onSave' | 'onChange' | 'onError' | 'onOpenAgent' | 'onOpenSource' |
  'onSaveRequest' | 'onHistory' | 'fileSystem' | 'createRuntime'>

interface EmbeddedEditorMount {
  root: HTMLElement
  toolbar: HTMLElement
  notice: HTMLElement
  /** The carrier decides the scope of the explicit Save keyboard shortcut. */
  keyboardTarget: Window | HTMLElement
  carrier: EmbeddedEditorCarrier
}

/** Own the shared editor in the supplied DOM without requiring an iframe or RPC peer.
 *
 * This is internal to the Web editor. An embedding carrier still owns its own
 * handshake, resource admission and authorization.
 */
export function createEmbeddedEditor({ root, toolbar, notice, keyboardTarget, carrier }: EmbeddedEditorMount) {
  let browser: BrowserHost | undefined
  let editor: ReturnType<typeof mountEditorWindow> | undefined
  let config: EmbeddingInitialization | undefined
  let database: ReturnType<typeof createCallbackWorkspaceDatabase> | undefined
  const disposers: (() => void)[] = []
  let stopped = false
  let mutations = Promise.resolve()
  let persistenceFailure = false
  const toolCalls = new Set<AbortController>()
  let toolSession: Promise<EmbeddedToolSession> | undefined
  let toolSessionLifetime: AbortController | undefined

  function report(error: unknown, context?: 'workspace-persistence') {
    if (stopped) return
    persistenceFailure = context === 'workspace-persistence'
    const detail = error instanceof Error ? error : new Error(String(error))
    notice.textContent = detail.message
    notice.hidden = false
    carrier.onError?.(detail)
  }

  function releaseEditor() {
    for (const controller of toolCalls) controller.abort(new Error('The editor workspace was closed'))
    toolSessionLifetime?.abort(new Error('The editor workspace was closed'))
    void toolSession?.then((tools) => tools.dispose()).catch(() => undefined)
    toolSession = undefined
    toolSessionLifetime = undefined
    disposers.splice(0).forEach((dispose) => dispose())
    editor?.dispose(); browser?.dispose()
    editor = undefined; browser = undefined; database = undefined
  }

  function openToolSession(): Promise<EmbeddedToolSession> {
    if (!browser) return Promise.reject(new Error('No workspace is open'))
    if (toolSession) return toolSession
    const current = browser.lifecycle.snapshot()
    if (!current) return Promise.reject(new Error('No workspace is open'))
    const owner = browser
    const lifetime = new AbortController()
    toolSessionLifetime = lifetime
    const opening = owner.agent.openTools(current.rootPath, lifetime.signal).catch((error) => {
      if (toolSession === opening) {
        toolSession = undefined
        toolSessionLifetime = undefined
      }
      throw error
    })
    toolSession = opening
    return opening
  }

  function requireOpen() {
    if (stopped || !config || !browser) throw new Error('The editor has not opened a workspace')
    return { config, browser }
  }

  function validateConfig(next: EmbeddingInitialization) {
    if (next.agent !== undefined && next.agent !== 'host') throw new Error('Unsupported Agent owner')
    if (next.runtime !== 'wasm' && next.runtime !== 'remote') throw new Error('Unsupported Tylina runtime')
    if ((next.runtime === 'remote' && !carrier.createRuntime) ||
      (next.fileSystem && !carrier.fileSystem) ||
      (next.directoryReader && (!next.fileSystem || !carrier.fileSystem?.readDirectory)) ||
      (next.history === 'host' && !carrier.onHistory) ||
      (next.sourceEditor === 'host' && !carrier.onOpenSource) ||
      (next.agent === 'host' && !carrier.onOpenAgent) ||
      (next.save === 'host' && !carrier.onSaveRequest)) {
      throw new Error('The embedding carrier does not provide a required capability')
    }
  }

  async function openWorkspace(workspace: EmbeddedWorkspace, revision?: string) {
    const initial = readEmbeddedWorkspace(workspace)
    const lifetime = new AbortController()
    const nextDatabase = createCallbackWorkspaceDatabase({ ...initial, revision,
      onSave: (workspace, { revision, removals }) => carrier.onSave(
        writeEmbeddedWorkspace(workspace, initial.session.currentWorkspace.entry.label),
        { signal: lifetime.signal, revision, removals }) })
    try {
      if (browser && !await browser.lifecycle.flush()) throw new Error('Save the current changes before opening another workspace')
    } catch (error) {
      nextDatabase.close()
      throw error
    }
    releaseEditor()
    notice.hidden = true
    if (stopped) { nextDatabase.close(); throw new Error('The embedding was disposed') }
    disposers.push(() => lifetime.abort())
    const files = config!.fileSystem ? createEmbeddedWorkspaceFiles(nextDatabase,
      { readFile: (path, signal) => carrier.fileSystem!.readFile(path, signal),
        readDirectory: config!.directoryReader ? (path, signal) => carrier.fileSystem!.readDirectory!(path, signal) : undefined },
      (rootPath, changedPaths) => browser?.notifyExternalWorkspaceChange({ rootPath, changedPaths })) : undefined
    if (files) disposers.push(files.dispose)
    let remote: ReturnType<typeof createRemoteBrowserRuntime> | undefined
    let next: BrowserHost
    try {
      remote = config!.runtime === 'remote' ? createRemoteBrowserRuntime(carrier.createRuntime!(), files?.read) : undefined
      next = await createBrowserHost({ database: nextDatabase, storageName: `tylina-embed-${crypto.randomUUID()}`, workspaceNavigation: false, runtime: remote, helpAssets, onError: report, resolveFiles: files?.read,
        resolveDirectory: files?.discover,
        sourceHistory: config!.history === 'host' ? { run: (direction, path) => {
          const filePath = path === undefined ? undefined : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path })
          if (filePath === null) { report(new Error('History target leaves the embedded workspace')); return }
          void Promise.resolve().then(() => carrier.onHistory!(direction, filePath)).catch(report)
        } } : undefined,
        sourceNavigation: config!.sourceEditor === 'host' ? { open: (request) => {
          const filePath = request.filePath === undefined ? undefined : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path: request.filePath })
          if (filePath === null) { report(new Error('Source navigation leaves the embedded workspace')); return }
          void Promise.resolve().then(() => carrier.onOpenSource!({ ...request, filePath })).catch(report)
        } } : undefined,
        agentNavigation: config!.agent === 'host' ? { open: () => { void Promise.resolve().then(() => carrier.onOpenAgent!()).catch(report) } } : undefined })
    } catch (error) {
      remote?.compiler.dispose()
      remote?.sourceCommands.dispose()
      remote?.languageService.dispose()
      releaseEditor()
      nextDatabase.close()
      throw error
    }
    if (stopped) { next.dispose(); throw new Error('The embedding was disposed') }
    browser = next
    database = nextDatabase
    toolbar.hidden = config!.toolbar === false
    if (!toolbar.hidden) disposers.push(mountToolbar(toolbar, next, report))
    disposers.push(next.lifecycle.subscribeWorkspace((workspace) => {
      const relative = (path: string | null): string | null => path === null
        ? null
        : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path })
      carrier.onChange?.({
        mainFile: relative(workspace.mainFilePath),
        activeFile: relative(workspace.activeSourceFilePath)
      })
    }))
    disposers.push(next.lifecycle.subscribe(() => {
      if (persistenceFailure && next.lifecycle.isReady() && !next.lifecycle.hasPendingChanges()) {
        notice.hidden = true
        persistenceFailure = false
      }
    }))
    editor = mountEditorWindow(root, next.host)
    if (config!.save === 'host') {
      const save = (rawEvent: Event) => {
        const event = rawEvent as KeyboardEvent
        if (event.code !== 'KeyS' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return
        event.preventDefault(); event.stopImmediatePropagation()
        void next.lifecycle.save().then((saved) => { if (saved) return carrier.onSaveRequest!() }).catch(report)
      }
      keyboardTarget.addEventListener('keydown', save, true)
      disposers.push(() => keyboardTarget.removeEventListener('keydown', save, true))
    }
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { unsubscribe(); reject(new Error('The embedded workspace did not open')) }, 60_000)
      const unsubscribe = next.lifecycle.subscribe(() => {
        if (next.lifecycle.isReady()) { clearTimeout(timeout); unsubscribe(); resolve() }
      })
      if (next.lifecycle.isReady()) { clearTimeout(timeout); unsubscribe(); resolve() }
      disposers.push(() => { clearTimeout(timeout); unsubscribe(); reject(new Error('The embedding was disposed')) })
    })
    if (stopped) throw new Error('The embedding was disposed')
    if (config!.theme) await next.host.editorSettings?.updateColorTheme(config!.theme)
    if (config!.locale) await next.host.editorSettings?.updateLocale(config!.locale)
    config = { ...config!, workspace, workspaceRevision: revision }
  }

  function serialize(action: () => Promise<void>): Promise<void> {
    const result = mutations.then(action)
    mutations = result.catch(() => undefined)
    return result
  }

  return {
    initialize(next: EmbeddingInitialization) {
      if (config) throw new Error('This editor is already initialized')
      if (stopped) throw new Error('The embedding was disposed')
      validateConfig(next)
      config = next
      return serialize(() => openWorkspace(next.workspace, next.workspaceRevision))
    },
    async listTools(requestSignal: AbortSignal) {
      if (requireOpen().config.tools !== true) throw new Error('This host did not enable document tools')
      requestSignal.throwIfAborted()
      const tools = await openToolSession()
      requestSignal.throwIfAborted()
      return tools.registry.definitions()
    },
    async callTool(name: string, input: unknown, requestSignal: AbortSignal) {
      if (requireOpen().config.tools !== true) throw new Error('This host did not enable document tools')
      if (typeof name !== 'string' || toolCalls.size >= 16) throw new Error('Invalid document tool call')
      const controller = new AbortController()
      toolCalls.add(controller)
      const signal = AbortSignal.any([controller.signal, requestSignal])
      try {
        signal.throwIfAborted()
        const tools = await openToolSession()
        signal.throwIfAborted()
        return await tools.registry.call(name, input, { signal })
      } finally { toolCalls.delete(controller) }
    },
    loadWorkspace(workspace: EmbeddedWorkspace, revision?: string) {
      requireOpen()
      return serialize(() => openWorkspace(workspace, revision))
    },
    refreshWorkspace(workspace: EmbeddedWorkspace, revision: EmbeddedWorkspaceRevision) {
      requireOpen()
      return serialize(async () => {
        const current = browser?.lifecycle.location()
        if (!current || !database || stopped) throw new Error('The embedded workspace was closed')
        const snapshot = readEmbeddedWorkspace(workspace, current.rootPath).workspace
        const refreshed = await database.refresh(snapshot, revision)
        if (stopped) throw new Error('The embedded workspace was closed')
        browser!.notifyExternalWorkspaceChange({ rootPath: current.rootPath,
          changedPaths: embeddedWorkspaceChangedPaths(refreshed.before, refreshed.workspace),
          ...(refreshed.before.mainFilePath !== snapshot.mainFilePath ? { mainFilePath: snapshot.mainFilePath } : {}) })
      })
    },
    snapshot() {
      const { browser, config } = requireOpen()
      const snapshot = browser.lifecycle.snapshot()
      if (!snapshot) throw new Error('No workspace is open')
      return writeEmbeddedWorkspace(snapshot, config.workspace.name)
    },
    async flush() {
      const saved = await requireOpen().browser.lifecycle.save()
      if (saved) notice.hidden = true
      return saved
    },
    setMode(mode: 'document' | 'split') {
      return requireOpen().browser.menus.commands.setSplitView.emit(mode === 'split')
    },
    setTheme(theme: 'light' | 'dark' | 'system') {
      const { config, browser } = requireOpen()
      config.theme = theme
      return browser.host.editorSettings?.updateColorTheme(theme)
    },
    dispose() {
      if (stopped) return
      stopped = true
      releaseEditor()
    }
  }
}
