import {
  getMonacoBulkEditService,
  initializeMonacoStandaloneServices,
  type MonacoPrivateBulkEditResult,
  type MonacoPrivateBulkEditService
} from './monaco-private'

export type MonacoWorkspaceEditHandler = (
  edits: unknown,
  options: unknown
) => Promise<MonacoPrivateBulkEditResult>

class MonacoWorkspaceEditBridge implements MonacoPrivateBulkEditService {
  #handler: MonacoWorkspaceEditHandler | null = null

  hasPreviewHandler(): boolean {
    return false
  }

  bind(handler: MonacoWorkspaceEditHandler): void {
    this.#handler = handler
  }

  unbind(handler?: MonacoWorkspaceEditHandler): void {
    if (!handler || this.#handler === handler) {
      this.#handler = null
    }
  }

  async apply(edits: unknown, options?: unknown): Promise<MonacoPrivateBulkEditResult> {
    if (!this.#handler) {
      throw new Error('Monaco workspace edit bridge has no active source repository')
    }
    return this.#handler(edits, options)
  }
}

interface MonacoServiceBootstrapState {
  bridge: MonacoWorkspaceEditBridge
  initialized: boolean
}

const globalState = globalThis as typeof globalThis & {
  __tylinaMonacoServiceBootstrap?: MonacoServiceBootstrapState
}

export function initializeTylinaMonacoServices(): MonacoWorkspaceEditBridge {
  const state =
    globalState.__tylinaMonacoServiceBootstrap ??
    (globalState.__tylinaMonacoServiceBootstrap = {
      bridge: new MonacoWorkspaceEditBridge(),
      initialized: false
    })

  if (!state.initialized) {
    initializeMonacoStandaloneServices(state.bridge)
    const installedService = getMonacoBulkEditService()
    if (installedService !== state.bridge) {
      throw new Error(
        'Monaco standalone services were initialized before the Tylina workspace edit bridge'
      )
    }
    state.initialized = true
  }

  return state.bridge
}

export function getTylinaMonacoWorkspaceEditBridge(): MonacoWorkspaceEditBridge {
  const state = globalState.__tylinaMonacoServiceBootstrap
  if (!state?.initialized) {
    throw new Error('Tylina Monaco services have not been initialized')
  }
  return state.bridge
}
