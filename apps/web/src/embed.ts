import { createRpcPeer, type RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddingInitialization } from '@tylina/embed/types'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { WorkspaceFileContent, WorkspaceDirectoryEntry } from '@tylina/editor-host/workspace-file-system'
import { createEmbeddedRemoteRuntime } from './embedded-runtime'
import { createEmbeddedEditor } from './embedded-editor'
import './web.css'

let peer: RpcPeer | undefined
let controller: ReturnType<typeof createEmbeddedEditor> | undefined
let remote: ReturnType<typeof createEmbeddedRemoteRuntime> | undefined
let stopped = false

/** The iframe owns transport authentication; the editor never receives raw messages. */
function connect(event: MessageEvent) {
  const parentOrigin = new URL(location.href).searchParams.get('parentOrigin')
  if (peer || stopped || event.source !== window.parent || event.origin !== parentOrigin ||
    event.data?.kind !== 'tylina/connect' || event.data.version !== 1 || event.ports.length !== 1) return
  window.removeEventListener('message', connect)
  controller = createEmbeddedEditor({
    root: document.getElementById('root')!,
    toolbar: document.getElementById('web-toolbar')!,
    notice: document.getElementById('web-notice')!,
    keyboardTarget: window,
    carrier: {
      onSave: (workspace, { signal, revision, removals }) => peer!.request<EmbeddedWorkspaceSaveResult | void>('save', {
        ...workspace, hostRevision: revision, hostRemovals: removals
      }, { timeoutMs: 0, signal }),
      onChange: (selection) => peer!.emit('change', selection),
      onError: (error) => peer!.emit('error', error.message),
      onOpenAgent: () => peer!.request<void>('openAgent'),
      onOpenSource: (request) => peer!.request<void>('openSource', request),
      onHistory: (direction, filePath) => peer!.request<void>('history', { direction, filePath }),
      onSaveRequest: () => peer!.request<void>('saveRequest'),
      fileSystem: {
        readFile: (path, signal) => peer!.request<WorkspaceFileContent | null>('readFile', path, { signal }),
        readDirectory: (path, signal) => peer!.request<WorkspaceDirectoryEntry[]>('readDirectory', path, { signal })
      },
      createRuntime: () => (remote = createEmbeddedRemoteRuntime(peer!))
    }
  })
  peer = createRpcPeer(event.ports[0], {
    async request(method, params, requestSignal) {
      const editor = controller!
      if (method === 'initialize') return editor.initialize(params as EmbeddingInitialization)
      if (method === 'listTools') return editor.listTools(requestSignal)
      if (method === 'callTool') {
        const call = params as { name: string; input: unknown }
        if (!call) throw new Error('Invalid document tool call')
        return editor.callTool(call.name, call.input, requestSignal)
      }
      if (method === 'loadWorkspace') {
        const { hostRevision, ...workspace } = params as EmbeddedWorkspace & { hostRevision?: string }
        return editor.loadWorkspace(workspace, hostRevision)
      }
      if (method === 'refreshWorkspace') {
        const next = params as { workspace: EmbeddedWorkspace } & EmbeddedWorkspaceRevision
        return editor.refreshWorkspace(next.workspace, next)
      }
      if (method === 'snapshot') return editor.snapshot()
      if (method === 'flush') return editor.flush()
      if (method === 'setMode' && (params === 'document' || params === 'split')) return editor.setMode(params)
      if (method === 'setTheme' && (params === 'light' || params === 'dark' || params === 'system')) return editor.setTheme(params)
      throw new Error(`Unknown editor command: ${method}`)
    },
    event(method, params) {
      if (method === 'languageNotification') remote?.acceptNotification(params as SourceEditorLanguageServiceServerNotification)
    },
    close() { stopped = true; controller?.dispose() }
  })
}

const dispose = () => { stopped = true; window.removeEventListener('message', connect); controller?.dispose(); peer?.close() }
window.addEventListener('message', connect)
window.addEventListener('pagehide', dispose, { once: true })
if (import.meta.hot) import.meta.hot.dispose(dispose)
