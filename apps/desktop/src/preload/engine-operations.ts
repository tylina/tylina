import type { IpcRenderer, IpcRendererEvent } from 'electron'
import { ENGINE_OPERATION_CHANNELS, type EngineOperationsApi, type SlowEngineOperation } from '@tylina/editor-host/engine-operations'

export function createEngineOperationsPreload(ipc: Pick<IpcRenderer, 'invoke' | 'send' | 'on' | 'removeListener'>): EngineOperationsApi {
  let snapshot: readonly SlowEngineOperation[] = []
  return {
    getSnapshot: () => snapshot,
    cancel: (id) => ipc.send(ENGINE_OPERATION_CHANNELS.cancel, id),
    subscribe(listener) {
      let active = true, received = false
      const changed = (_event: IpcRendererEvent, value: readonly SlowEngineOperation[]) => {
        received = true; snapshot = value; listener()
      }
      ipc.on(ENGINE_OPERATION_CHANNELS.changed, changed)
      void ipc.invoke(ENGINE_OPERATION_CHANNELS.snapshot).then((value: readonly SlowEngineOperation[]) => {
        if (active && !received) { snapshot = value; listener() }
      }).catch(() => {})
      return () => { active = false; ipc.removeListener(ENGINE_OPERATION_CHANNELS.changed, changed) }
    }
  }
}
