import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import {
  PRESENTER_CHANNELS,
  normalizePresenterState,
  type PresenterAudienceApi,
  type PresenterState
} from '@tylina/editor-host/presenter'

const api: PresenterAudienceApi = {
  getSession() {
    return ipcRenderer.invoke(PRESENTER_CHANNELS.getSession)
  },
  command(request) {
    return ipcRenderer.invoke(PRESENTER_CHANNELS.command, request)
  },
  stop(sessionId) {
    return ipcRenderer.invoke(PRESENTER_CHANNELS.stop, sessionId)
  },
  onState(handler) {
    const listener = (_event: IpcRendererEvent, value: unknown): void => {
      if (value === null) {
        handler(null)
        return
      }
      const state = normalizePresenterState(value)
      if (state) handler(state)
    }
    ipcRenderer.on(PRESENTER_CHANNELS.state, listener)
    return () => ipcRenderer.removeListener(PRESENTER_CHANNELS.state, listener)
  }
}

contextBridge.exposeInMainWorld('tylinaPresenter', api)
