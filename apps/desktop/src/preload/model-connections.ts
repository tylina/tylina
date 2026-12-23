import type { IpcRenderer } from 'electron'
import { MODEL_CONNECTION_CHANNELS as channels, type DesktopModelConnectionsBridge } from '../model-connections-bridge'

export function createModelConnectionsBridge(ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>): DesktopModelConnectionsBridge {
  return {
    list: () => ipc.invoke(channels.list),
    save: input => ipc.invoke(channels.save, input),
    remove: id => ipc.invoke(channels.remove, id),
    forgetKey: id => ipc.invoke(channels.forget, id),
    models: (input, requestId) => ipc.invoke(channels.models, input, requestId),
    cancel: requestId => ipc.invoke(channels.cancel, requestId),
    onChanged(handler) {
      const listener = () => handler()
      ipc.on(channels.changed, listener)
      return () => { ipc.removeListener(channels.changed, listener) }
    }
  }
}
