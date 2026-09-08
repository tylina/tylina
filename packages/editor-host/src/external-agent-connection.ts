import type { AppLocale } from './locale'

export const EXTERNAL_AGENT_CONNECTION_CHANNEL = 'tylina:external-agent:manage-connection'

export interface ExternalAgentConnectionRequest {
  workspaceRootPath: string
  locale: AppLocale
}
