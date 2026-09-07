/// <reference lib="webworker" />
import { WasmLanguageServer } from '../generated/asset-urls.js'
import { createTinymistWorkspaceConfigurationResponse } from '@tylina/editor-host/tinymist-client-config'
import { isFontPath, loadCompilerAssets, type AssetChanges, type CompilerAssets } from './compiler-assets'
import type { LanguageServiceMessage, LanguageServiceResponse } from './language-service-protocol'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { EngineProgress } from '@tylina/document-intelligence/protocol'

const worker = self as unknown as DedicatedWorkerGlobalScope
let runtime: Promise<void> | undefined
let assets: CompilerAssets
let server: WasmLanguageServer
let queue = Promise.resolve()
let busy = false
let flushScheduled = false
const events: number[] = []
const notifications: SourceEditorLanguageServiceServerNotification[] = []
const workspaceFonts = new Map<string, string>()

function post(message: LanguageServiceResponse) { worker.postMessage(message) }

async function initialize() {
  assets = await loadCompilerAssets()
  server = new WasmLanguageServer({
    sendEvent(id: number) {
      events.push(id)
      queueMicrotask(() => {
        drainEvents()
        scheduleFlush()
      })
    },
    sendNotification(notification: SourceEditorLanguageServiceServerNotification) {
      // Debug logs are not editor state and can overwhelm a browser message queue.
      if (!['window/logMessage', 'tmLog'].includes(notification.method)) notifications.push(notification)
      scheduleFlush()
    },
    sendRequest(request: { id: number; method: string; params: unknown }) {
      queueMicrotask(() => {
        const result = request.method === 'workspace/configuration'
          ? createTinymistWorkspaceConfigurationResponse(request.params)
          : request.method === 'workspace/applyEdit'
            ? { applied: false, failureReason: 'Server-initiated edits require the editor workspace edit boundary' }
            : null
        server.response({ id: request.id, result })
        drainEvents()
        scheduleFlush()
      })
    },
    resolveFn(spec: { namespace: string; name: string; version: string }) {
      return assets.compiler.package_root(`@${spec.namespace}/${spec.name}:${spec.version}`)
    }
  })
}

function drainEvents() {
  while (events.length) server.event(events.shift()!)
}

async function settle(progress?: (progress: EngineProgress) => void) {
  for (let attempt = 0; attempt < 64; attempt++) {
    progress?.({ phase: 'running' })
    drainEvents()
    const changed = await assets.resolveMissing(publishAssets, progress)
    if (!changed.fonts && !changed.packages) {
      // Only diagnostics from the final dependency state reach the editor.
      const finalDiagnostics = new Map<string, SourceEditorLanguageServiceServerNotification>()
      for (const notification of notifications.splice(0)) {
        if (notification.method === 'textDocument/publishDiagnostics') {
          finalDiagnostics.set((notification.params as { uri: string }).uri, notification)
        } else post({ type: 'notification', notification })
      }
      for (const notification of finalDiagnostics.values()) post({ type: 'notification', notification })
      return changed
    }
  }
  throw new Error('The language service exceeded the dependency resolution limit')
}

function publishAssets(changed: AssetChanges) {
  if (changed.fonts) server.set_fonts(assets.compiler)
  if (changed.packages) server.sync_packages(assets.compiler)
}

function scheduleFlush() {
  if (busy || flushScheduled) return
  flushScheduled = true
  queueMicrotask(() => {
    flushScheduled = false
    enqueue(async () => { await settle() })
  })
}

function enqueue(task: () => Promise<void>) {
  queue = queue.then(async () => {
    busy = true
    try { await task() }
    catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      post({ type: 'notification', notification: { method: 'window/showMessage', params: { type: 1, message: errorMessage(error) } } })
    } finally { busy = false }
  })
  void queue.catch((error: unknown) => setTimeout(() => { throw error }, 0))
}

function syncFonts(params: unknown) {
  const changes = params as { inserts?: Array<{ uri: string; content: { type: string; content?: string } }>; removes?: string[] }
  for (const uri of changes.removes ?? []) workspaceFonts.delete(uri)
  for (const { uri, content } of changes.inserts ?? []) {
    if (!isFontPath(new URL(uri).pathname)) continue
    if (content.content !== undefined) workspaceFonts.set(uri, content.content)
    else workspaceFonts.delete(uri)
  }
  if (assets.replaceWorkspaceFonts([...workspaceFonts].sort(([a], [b]) => a.localeCompare(b)).map(([path, contentsBase64]) => ({ path, contentsBase64 })))) {
    server.set_fonts(assets.compiler)
  }
}

worker.addEventListener('message', ({ data }: MessageEvent<LanguageServiceMessage>) => {
  const progress = (progress: EngineProgress) => post({ id: data.id, type: 'progress', progress })
  progress({ phase: 'queued' })
  enqueue(async () => {
    try {
      if (!runtime) progress({ phase: 'initializing' })
      try { await (runtime ??= initialize()) }
      catch (error) { runtime = undefined; throw error }
      progress({ phase: 'running' })
      const recovering = assets.recoverFailedQueries()
      if (data.method === 'tinymist/fsChange') syncFonts(data.params)
      const invoke = () => data.type === 'request' ? server.request(data.method, data.params) : server.notify(data.method, data.params)
      let result = await invoke()
      // Publish fresh font slots after source notifications have applied, so recovery
      // discovers dependencies from the current source, including same-source retries.
      if (data.method === 'initialized' || recovering) server.set_fonts(assets.compiler)
      drainEvents()
      // Query responses computed before dependencies arrive must be queried again.
      const changed = await assets.resolveMissing(publishAssets, progress)
      await settle(progress)
      if (data.type === 'request' && data.method !== 'initialize' && data.method !== 'workspace/executeCommand'
        && data.method !== 'tinymist/fsChange' && (recovering || changed.fonts || changed.packages)) result = await invoke()
      if (isResponseError(result)) post({ id: data.id, error: result })
      else post({ id: data.id, result })
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      post({ id: data.id, error: { message: errorMessage(error) } })
    }
  })
})

function errorMessage(error: unknown) { return error instanceof Error ? error.message : String(error) }
function isResponseError(value: unknown): value is { code: number; message: string } {
  return typeof value === 'object' && value !== null && 'code' in value && 'message' in value
    && typeof value.code === 'number' && typeof value.message === 'string'
}
