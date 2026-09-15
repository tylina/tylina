import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRemovals, EmbeddingInitialization, EmbeddingOptions, RuntimeRequest, TylinaEditor } from './types'
import type { ToolResult } from '@tylina/agent-tools/registry'
export type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddedWorkspaceRemovals, EmbeddedRuntime, EmbeddingOptions, RuntimeRequest, TylinaEditor } from './types'
export type { EmbeddedFileReader, WorkspaceFileSystem, WorkspaceFileStat, WorkspaceDirectoryEntry, WorkspaceFileContent } from './types'

/** Mount in any page without sharing its DOM, styles, Monaco globals, or storage. */
export async function createTylinaEditor(container: HTMLElement, options: EmbeddingOptions): Promise<TylinaEditor> {
  options.signal?.throwIfAborted()
  const url = new URL(options.editorUrl, location.href)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Tylina requires an HTTP(S) editor URL')
  url.searchParams.set('parentOrigin', location.origin)
  const frame = document.createElement('iframe')
  frame.title = options.workspace.name || 'Tylina editor'
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0;color-scheme:normal;'
  frame.allow = 'clipboard-read; clipboard-write'
  frame.src = url.href
  const abort = new AbortController()
  const runtime = options.createRuntime?.()
  let peer: RpcPeer | undefined
  let unsubscribe: (() => void) | undefined
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    options.signal?.removeEventListener('abort', dispose)
    abort.abort()
    unsubscribe?.()
    peer?.close()
    runtime?.dispose()
    frame.remove()
  }
  options.signal?.addEventListener('abort', dispose, { once: true })
  const report = (error: unknown) => options.onError?.(error instanceof Error ? error : new Error(String(error)))
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The Tylina editor page did not load')), 30_000)
      abort.signal.addEventListener('abort', () => { clearTimeout(timer); reject(abort.signal.reason) }, { once: true })
      frame.addEventListener('error', () => { clearTimeout(timer); reject(new Error('The Tylina editor page could not load')) }, { once: true })
      frame.addEventListener('load', () => {
        clearTimeout(timer)
        const channel = new MessageChannel()
        peer = createRpcPeer(channel.port1, {
          async request(method, params, requestSignal) {
            const signal = AbortSignal.any([abort.signal, requestSignal])
            if (method === 'save') {
              const { hostRevision, hostRemovals, ...workspace } = params as EmbeddedWorkspace & {
                hostRevision?: string; hostRemovals: EmbeddedWorkspaceRemovals
              }
              return options.onSave(workspace, { signal, revision: hostRevision, removals: hostRemovals })
            }
            if (method === 'saveRequest' && options.onSaveRequest) return options.onSaveRequest()
            if (method === 'history' && options.onHistory) {
              const history = params as { direction: 'undo' | 'redo'; filePath?: string }
              if (history.direction !== 'undo' && history.direction !== 'redo') throw new Error('Invalid history direction')
              return options.onHistory(history.direction, history.filePath)
            }
            if (method === 'openAgent' && options.onOpenAgent) return options.onOpenAgent()
            if (method === 'openSource' && options.onOpenSource) return options.onOpenSource(params as import('@tylina/editor-host/source-navigation').SourceNavigationRequest)
            if (method === 'readFile' && options.fileSystem) {
              if (typeof params !== 'string') throw new Error('Invalid workspace file path')
              return options.fileSystem.readFile(params, signal)
            }
            if (method === 'readDirectory' && options.fileSystem?.readDirectory) {
              if (typeof params !== 'string') throw new Error('Invalid workspace directory path')
              return options.fileSystem.readDirectory(params, signal)
            }
            if (method === 'runtime' && runtime) return runtime.request(params as RuntimeRequest, signal)
            throw new Error(`Unsupported embedding request: ${method}`)
          },
          event(method, params) {
            try {
              if (method === 'change') {
                const selection = readEmbeddedWorkspaceSelection(params)
                options.onChange?.(selection)
              }
              else if (method === 'error') report(new Error(String(params)))
            } catch (error) { report(error) }
          },
          close(error) { if (!disposed) { report(error); dispose() } }
        })
        unsubscribe = runtime?.onNotification((notification) => peer?.emit('languageNotification', notification))
        frame.contentWindow!.postMessage({ kind: 'tylina/connect', version: 1 }, url.origin, [channel.port2])
        resolve()
      }, { once: true })
      container.append(frame)
    })
    await peer!.request('initialize', { workspace: options.workspace, workspaceRevision: options.workspaceRevision, runtime: runtime ? 'remote' : 'wasm',
      fileSystem: Boolean(options.fileSystem), directoryReader: Boolean(options.fileSystem?.readDirectory),
      agent: options.onOpenAgent ? 'host' : undefined, sourceEditor: options.onOpenSource ? 'host' : undefined, history: options.onHistory ? 'host' : undefined, save: options.onSaveRequest ? 'host' : undefined, toolbar: options.toolbar, theme: options.theme, locale: options.locale, tools: options.tools } satisfies EmbeddingInitialization)
    frame.addEventListener('load', () => { if (!disposed) peer?.close(new Error('The Tylina editor page navigated away')) }, { once: true })
    return {
      element: frame,
      getWorkspace: () => peer!.request<EmbeddedWorkspace>('snapshot'),
      save: () => peer!.request<boolean>('flush', undefined, { timeoutMs: 0 }),
      loadWorkspace: (workspace, options) => peer!.request<void>('loadWorkspace', { ...workspace, hostRevision: options?.revision }, { timeoutMs: 0 }),
      refreshWorkspace: (workspace, revision) => peer!.request<void>('refreshWorkspace', { workspace, ...revision }, { timeoutMs: 0 }),
      setMode: (mode) => peer!.request<void>('setMode', mode),
      setTheme: (theme) => peer!.request<void>('setTheme', theme),
      listTools: () => peer!.request('listTools'),
      async callTool(name, input, { signal } = {}) {
        signal?.throwIfAborted()
        // Wait for the receiver’s actual operation and cleanup before settling cancellation.
        return peer!.request<ToolResult>('callTool', { name, input }, { timeoutMs: 0, signal })
      },
      dispose
    }
  } catch (error) { dispose(); throw error }
}

function readEmbeddedWorkspaceSelection(
  value: unknown
): Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'> | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object') {
    throw new Error('Invalid embedded workspace selection')
  }
  const selection = value as { mainFile?: unknown; activeFile?: unknown }
  if (
    selection.mainFile !== null && typeof selection.mainFile !== 'string' ||
    selection.activeFile !== null && typeof selection.activeFile !== 'string'
  ) {
    throw new Error('Invalid embedded workspace selection')
  }
  return {
    mainFile: selection.mainFile,
    activeFile: selection.activeFile
  } as Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>
}
