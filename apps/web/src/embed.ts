import { createBrowserHost } from '@tylina/browser-host'
import { createCallbackWorkspaceDatabase, createEmbeddedWorkspaceFiles, embeddedWorkspaceChangedPaths, readEmbeddedWorkspace, writeEmbeddedWorkspace } from '@tylina/browser-host/embedding'
import { mountEditorWindow } from '@tylina/editor'
import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddingInitialization } from '@tylina/embed/types'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import { createEmbeddedRemoteRuntime } from './embedded-runtime'
import { mountToolbar } from './toolbar'
import helpAssets from 'virtual:tylina-help'
import './web.css'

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
const toolCalls = new Map<string, AbortController>()

function report(error: unknown, context?: 'workspace-persistence') {
  persistenceFailure = context === 'workspace-persistence'
  const message = error instanceof Error ? error.message : String(error)
  notice.textContent = message
  notice.hidden = false
  if (!stopped) peer?.emit('error', message)
}

function releaseEditor() {
  for (const controller of toolCalls.values()) controller.abort(new Error('The editor workspace was closed'))
  disposers.splice(0).forEach((dispose) => dispose())
  editor?.dispose(); browser?.dispose()
  editor = undefined; browser = undefined; remote = undefined; database = undefined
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
    { readFile: (path) => peer!.request('readFile', path),
      readDirectory: config!.directoryReader ? (path) => peer!.request('readDirectory', path) : undefined },
    (rootPath, changedPaths) => browser?.notifyExternalWorkspaceChange({ rootPath, changedPaths })) : undefined
  if (files) disposers.push(files.dispose)
  remote = config!.runtime === 'remote' ? createEmbeddedRemoteRuntime(peer!, files?.read) : undefined
  const next = await createBrowserHost({ database: nextDatabase, storageName: `tylina-embed-${crypto.randomUUID()}`, workspaceNavigation: false, runtime: remote, helpAssets, onError: report, resolveFiles: files?.read,
    resolveDirectory: files?.discover,
    agentNavigation: config!.agent === 'host' ? { open: () => { void peer!.request('openAgent').catch(report) } } : undefined })
  if (stopped) { next.dispose(); throw new Error('The embedding was disposed') }
  browser = next
  database = nextDatabase
  toolbar.hidden = config!.toolbar === false
  if (!toolbar.hidden) disposers.push(mountToolbar(toolbar, next, report))
  disposers.push(next.lifecycle.subscribeWorkspace(() => peer!.emit('change')))
  disposers.push(next.lifecycle.subscribe(() => {
    if (persistenceFailure && next.lifecycle.isReady() && !next.lifecycle.hasPendingChanges()) {
      notice.hidden = true
      persistenceFailure = false
    }
  }))
  editor = mountEditorWindow(root, next.host)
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
    async request(method, params) {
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
        const current = browser.lifecycle.snapshot()
        if (!current) throw new Error('No workspace is open')
        if (method === 'listTools') {
          const tools = await browser.agent.openTools(current.rootPath, new AbortController().signal)
          try { return tools.registry.definitions() } finally { tools.dispose() }
        }
        const call = params as { id: string; name: string; input: unknown }
        if (!call || typeof call.id !== 'string' || call.id.length > 128 || typeof call.name !== 'string' ||
          toolCalls.has(call.id) || toolCalls.size >= 16) throw new Error('Invalid document tool call')
        const controller = new AbortController()
        toolCalls.set(call.id, controller)
        try {
          const tools = await browser.agent.openTools(current.rootPath, controller.signal)
          try {
            const registry = call.name === 'tylina' ? tools.registry : tools.operations
            return await registry.call(call.name, call.input, { signal: controller.signal })
          }
          finally { tools.dispose() }
        } finally { toolCalls.delete(call.id) }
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
      if (method === 'cancelTool' && typeof params === 'string') toolCalls.get(params)?.abort(new Error('The document tool call was cancelled'))
      if (method === 'languageNotification') remote?.acceptNotification(params as SourceEditorLanguageServiceServerNotification)
    },
    close() { stopped = true; releaseEditor() }
  })
}

const dispose = () => { stopped = true; window.removeEventListener('message', connect); releaseEditor(); peer?.close() }
window.addEventListener('message', connect)
window.addEventListener('pagehide', dispose, { once: true })
if (import.meta.hot) import.meta.hot.dispose(dispose)
