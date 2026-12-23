import { openPiSession, type PiSessionOptions } from '@tylina/agent-harness/pi/runtime'
import { createPiFileSystem } from './files'

export interface BrowserPiOptions extends Omit<PiSessionOptions, 'fileSystem' | 'sessionsRoot'> {
  storageName: string
}

/** The caller holds the session Web Lock while the portable harness uses IndexedDB. */
export function openBrowserPiSession(options: BrowserPiOptions) {
  return openPiSession({ ...options, fileSystem: createPiFileSystem(options.storageName, options.sessionId),
    sessionsRoot: '/sessions' })
}
