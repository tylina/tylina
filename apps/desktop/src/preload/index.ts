import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('tylina', {
  platform: process.platform
})

