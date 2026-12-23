import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'

export const MODEL_CONNECTION_CHANNELS = {
  list: 'tylina:model-connections:list',
  save: 'tylina:model-connections:save',
  remove: 'tylina:model-connections:remove',
  forget: 'tylina:model-connections:forget',
  models: 'tylina:model-connections:models',
  cancel: 'tylina:model-connections:cancel',
  changed: 'tylina:model-connections:changed'
} as const

export interface DesktopModelConnectionsBridge extends Omit<AgentModelConnectionsApi, 'models'> {
  models(input: Parameters<AgentModelConnectionsApi['models']>[0], requestId: string): Promise<string[]>
  cancel(requestId: string): Promise<void>
}

export type DesktopTylinaApi = TylinaApi & { modelConnectionsBridge: DesktopModelConnectionsBridge }
