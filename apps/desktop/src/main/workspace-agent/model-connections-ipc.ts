import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'
import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'
import { MODEL_CONNECTION_CHANNELS as channels } from '../../model-connections-bridge'

const requestId = z.uuid()
const probe = z.object({ id: z.uuid().optional(), baseUrl: z.string().max(2048), apiKey: z.string().max(8192).optional() })
const connectionInput = z.object({
  id: z.uuid().nullable(), name: z.string().max(80), baseUrl: z.string().max(2048),
  apiKey: z.string().max(8192).optional(), model: z.string().max(256), images: z.boolean(),
  thinking: z.enum(['default', 'enabled', 'disabled']), apiProtocol: z.enum(['chat-completions', 'responses']).optional(),
  reasoningApi: z.enum(['auto', 'none', 'effort', 'thinking-effort', 'nested']).optional(),
  reasoningLevels: z.array(z.string().max(64)).max(32).optional(), keyStorage: z.enum(['session', 'device'])
})

/** Credentials cross the trusted editor preload once; only summaries return to the renderer. */
export function registerDesktopModelConnectionsIpc({
  ipcMain, connections, getWindow
}: {
  ipcMain: Pick<IpcMain, 'handle'>
  connections: AgentModelConnectionsApi
  getWindow(): BrowserWindow | null
}) {
  const pending = new Map<string, AbortController>()
  const owner = (event: IpcMainInvokeEvent) => {
    const window = getWindow()
    if (!window || window.isDestroyed() || window.webContents !== event.sender ||
      event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted model connection request')
    return event.sender
  }
  connections.onChanged(() => {
    const window = getWindow()
    if (!window || window.isDestroyed()) return
    window.webContents.send(channels.changed)
    window.webContents.send(WORKSPACE_AGENT_CHANNELS.catalogChanged)
  })
  ipcMain.handle(channels.list, event => { owner(event); return connections.list() })
  ipcMain.handle(channels.save, (event, input) => {
    owner(event)
    const result = connectionInput.safeParse(input)
    if (!result.success) throw new Error('Invalid model connection settings')
    return connections.save(result.data)
  })
  ipcMain.handle(channels.remove, (event, id) => { owner(event); return connections.remove(requestId.parse(id)) })
  ipcMain.handle(channels.forget, (event, id) => { owner(event); return connections.forgetKey(requestId.parse(id)) })
  ipcMain.handle(channels.models, async (event, value, id) => {
    const sender = owner(event), parsed = probe.safeParse(value)
    if (!parsed.success) throw new Error('Invalid model discovery request')
    const key = sender.id + ':' + requestId.parse(id)
    if (pending.has(key) || pending.size >= 8) throw new Error('Model discovery is already in progress')
    const controller = new AbortController(), abort = () => controller.abort()
    pending.set(key, controller); sender.once('destroyed', abort)
    try { return await connections.models(parsed.data, controller.signal) }
    finally { pending.delete(key); sender.removeListener('destroyed', abort) }
  })
  ipcMain.handle(channels.cancel, (event, id) => {
    const sender = owner(event)
    pending.get(sender.id + ':' + requestId.parse(id))?.abort()
  })
}
