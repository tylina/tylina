import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createBrowserHost } from '@tylina/browser-host'
import manifest from '../package.json'
import { createCallbackWorkspaceDatabase, createEmbeddedWorkspaceFiles, embeddedWorkspaceChangedPaths, readEmbeddedWorkspace, writeEmbeddedWorkspace } from '@tylina/browser-host/embedding'
import { mountEditorWindow } from '@tylina/editor'
import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddingInitialization } from '@tylina/embed/types'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import { createEmbeddedRemoteRuntime } from './embedded-runtime'
import { mountToolbar } from './toolbar'
import helpAssets from 'virtual:tylina-help'
import './web.css'

type BrowserHost = Awaited<ReturnType<typeof createBrowserHost>>
type EmbeddedToolSession = Awaited<ReturnType<BrowserHost['agent']['openTools']>>

const root = document.getElementById('root')!
const toolbar = document.getElementById('web-toolbar')!
const notice = document.getElementById('web-notice')!
let peer: RpcPeer | undefined
let browser: Awaited<ReturnType<typeof createBrowserHost>> | undefined
let remote: ReturnType<typeof createEmbeddedRemoteRuntime> | undefined
let editor: ReturnType<typeof mountEditorWindow> | undefined
let config: EmbeddingInitialization | undefined
let database: ReturnType<typeof createCallbackWorkspaceDatabase> | undefined
let disposers: (() => void)[] = []
let stopped = false
let mutations = Promise.resolve()
let persistenceFailure = false
const toolCalls = new Set<AbortController>()
let toolSession: Promise<EmbeddedToolSession> | undefined
let toolSessionLifetime: AbortController | undefined

function report(error: unknown, context?: 'workspace-persistence') {
  persistenceFailure = context === 'workspace-persistence'
  const message = error instanceof Error ? error.message : String(error)
  notice.textContent = message
  notice.hidden = false
  if (!stopped) peer?.emit('error', message)
}

function releaseEditor() {
  for (const controller of toolCalls) controller.abort(new Error('The editor workspace was closed'))
  toolSessionLifetime?.abort(new Error('The editor workspace was closed'))
  void toolSession?.then((tools) => tools.dispose()).catch(() => undefined)
  toolSession = undefined
  toolSessionLifetime = undefined
  disposers.splice(0).forEach((dispose) => dispose())
  editor?.dispose(); browser?.dispose()
  editor = undefined; browser = undefined; remote = undefined; database = undefined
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

async function openWorkspace(workspace: EmbeddedWorkspace, revision?: string) {
  const initial = readEmbeddedWorkspace(workspace)
  const nextDatabase = createCallbackWorkspaceDatabase({ ...initial, revision,
    onSave: (workspace, { revision, removals }) => peer!.request<EmbeddedWorkspaceSaveResult | void>('save', {
      ...writeEmbeddedWorkspace(workspace, initial.session.currentWorkspace.entry.label), hostRevision: revision, hostRemovals: removals
    }, { timeoutMs: 0 }) })
  if (browser && !await browser.lifecycle.flush()) { nextDatabase.close(); throw new Error('Save the current changes before opening another workspace') }
  releaseEditor()
  notice.hidden = true
  if (stopped) throw new Error('The embedding was disposed')
  const files = config!.fileSystem ? createEmbeddedWorkspaceFiles(nextDatabase,
    { readFile: (path, signal) => peer!.request('readFile', path, { signal }),
      readDirectory: config!.directoryReader ? (path, signal) => peer!.request('readDirectory', path, { signal }) : undefined },
    (rootPath, changedPaths) => browser?.notifyExternalWorkspaceChange({ rootPath, changedPaths })) : undefined
  if (files) disposers.push(files.dispose)
  remote = config!.runtime === 'remote' ? createEmbeddedRemoteRuntime(peer!, files?.read) : undefined
  const next = await createBrowserHost({ database: nextDatabase, storageName: `tylina-embed-${crypto.randomUUID()}`, applicationVersion: manifest.version, workspaceNavigation: false, runtime: remote, helpAssets, onError: report, resolveFiles: files?.read,
    resolveDirectory: files?.discover,
    sourceHistory: config!.history === 'host' ? { run: (direction, path) => {
      const filePath = path === undefined ? undefined : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path })
      if (filePath === null) { report(new Error('History target leaves the embedded workspace')); return }
      void peer!.request('history', { direction, filePath }).catch(report)
    } } : undefined,
    sourceNavigation: config!.sourceEditor === 'host' ? { open: (request) => {
      const filePath = request.filePath === undefined ? undefined : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path: request.filePath })
      if (filePath === null) { report(new Error('Source navigation leaves the embedded workspace')); return }
      void peer!.request('openSource', { ...request, filePath }).catch(report)
    } } : undefined,
    agentNavigation: config!.agent === 'host' ? { open: () => { void peer!.request('openAgent').catch(report) } } : undefined })
  if (stopped) { next.dispose(); throw new Error('The embedding was disposed') }
  browser = next
  database = nextDatabase
  toolbar.hidden = config!.toolbar === false
  if (!toolbar.hidden) disposers.push(mountToolbar(toolbar, next, report))
  disposers.push(next.lifecycle.subscribeWorkspace((workspace) => {
    const relative = (path: string | null): string | null => path === null
      ? null
      : createWorkspacePathRelative({ rootPath: initial.workspace.rootPath, path })
    peer!.emit('change', {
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
    const save = (event: KeyboardEvent) => {
      if (event.code !== 'KeyS' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return
      event.preventDefault(); event.stopImmediatePropagation()
      void next.lifecycle.save().then((saved) => { if (saved) return peer!.request('saveRequest') }).catch(report)
    }
    window.addEventListener('keydown', save, true)
    disposers.push(() => window.removeEventListener('keydown', save, true))
  }
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { unsubscribe(); reject(new Error('The embedded workspace did not open')) }, 60_000)
    const unsubscribe = next.lifecycle.subscribe(() => {
      if (next.lifecycle.isReady()) { clearTimeout(timeout); unsubscribe(); resolve() }
    })
    if (next.lifecycle.isReady()) { clearTimeout(timeout); unsubscribe(); resolve() }
    disposers.push(() => { clearTimeout(timeout); unsubscribe(); reject(new Error('The embedding was disposed')) })
  })
  if (config!.theme) await next.host.editorSettings?.updateColorTheme(config!.theme)
  if (config!.locale) await next.host.editorSettings?.updateLocale(config!.locale)
  config = { ...config!, workspace, workspaceRevision: revision }
}

function serialize(action: () => Promise<void>): Promise<void> {
  const result = mutations.then(action)
  mutations = result.catch(() => undefined)
  return result
}

function connect(event: MessageEvent) {
  const parentOrigin = new URL(location.href).searchParams.get('parentOrigin')
  if (peer || stopped || event.source !== window.parent || event.origin !== parentOrigin ||
    event.data?.kind !== 'tylina/connect' || event.data.version !== 1 || event.ports.length !== 1) return
  window.removeEventListener('message', connect)
  peer = createRpcPeer(event.ports[0], {
    async request(method, params, requestSignal) {
      if (method === 'initialize') {
        if (config) throw new Error('This editor is already initialized')
        config = params as EmbeddingInitialization
        if (config.agent !== undefined && config.agent !== 'host') throw new Error('Unsupported Agent owner')
        if (config.runtime !== 'wasm' && config.runtime !== 'remote') throw new Error('Unsupported Tylina runtime')
        return serialize(() => openWorkspace(config!.workspace, config!.workspaceRevision))
      }
      if (!config || !browser) throw new Error('The editor has not opened a workspace')
      if (method === 'listTools' || method === 'callTool') {
        if (config.tools !== true) throw new Error('This host did not enable document tools')
        if (method === 'listTools') {
          requestSignal.throwIfAborted()
          const tools = await openToolSession()
          requestSignal.throwIfAborted()
          return tools.registry.definitions()
        }
        const call = params as { name: string; input: unknown }
        if (!call || typeof call.name !== 'string' || toolCalls.size >= 16) throw new Error('Invalid document tool call')
        const controller = new AbortController()
        toolCalls.add(controller)
        const signal = AbortSignal.any([controller.signal, requestSignal])
        try {
          signal.throwIfAborted()
          const tools = await openToolSession()
          signal.throwIfAborted()
          return await tools.registry.call(call.name, call.input, { signal })
        } finally { toolCalls.delete(controller) }
      }
      if (method === 'loadWorkspace') {
        const { hostRevision, ...workspace } = params as EmbeddedWorkspace & { hostRevision?: string }
        return serialize(() => openWorkspace(workspace, hostRevision))
      }
      if (method === 'refreshWorkspace') return serialize(async () => {
        const next = params as { workspace: EmbeddedWorkspace } & EmbeddedWorkspaceRevision
        const current = browser?.lifecycle.location()
        if (!current || !database) throw new Error('The embedded workspace was closed')
        const snapshot = readEmbeddedWorkspace(next.workspace, current.rootPath).workspace
        const refreshed = await database.refresh(snapshot, next)
        browser!.notifyExternalWorkspaceChange({ rootPath: current.rootPath,
          changedPaths: embeddedWorkspaceChangedPaths(refreshed.before, refreshed.workspace),
          ...(refreshed.before.mainFilePath !== snapshot.mainFilePath ? { mainFilePath: snapshot.mainFilePath } : {}) })
      })
      if (method === 'snapshot') {
        const snapshot = browser.lifecycle.snapshot()
        if (!snapshot) throw new Error('No workspace is open')
        return writeEmbeddedWorkspace(snapshot, config.workspace.name)
      }
      if (method === 'flush') {
        const saved = await browser.lifecycle.save()
        if (saved) notice.hidden = true
        return saved
      }
      if (method === 'setMode' && (params === 'document' || params === 'split')) return browser.menus.commands.setSplitView.emit(params === 'split')
      if (method === 'setTheme' && (params === 'light' || params === 'dark' || params === 'system')) {
        config.theme = params
        return browser.host.editorSettings?.updateColorTheme(params)
      }
      throw new Error(`Unknown editor command: ${method}`)
    },
    event(method, params) {
      if (method === 'languageNotification') remote?.acceptNotification(params as SourceEditorLanguageServiceServerNotification)
    },
    close() { stopped = true; releaseEditor() }
  })
}

const dispose = () => { stopped = true; window.removeEventListener('message', connect); releaseEditor(); peer?.close() }
window.addEventListener('message', connect)
window.addEventListener('pagehide', dispose, { once: true })
if (import.meta.hot) import.meta.hot.dispose(dispose)
