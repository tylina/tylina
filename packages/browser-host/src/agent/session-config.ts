import type { AgentModelConnection } from '@tylina/editor-host/agent-models'
import type { WorkspaceAgentSessionConfigOption } from '@tylina/editor-host/workspace-agent'
import type { ChatRequest } from '@tylina/agent-harness/protocol'
import { reasoningConfig, type ModelInfo, type ReasoningConnection } from '@tylina/agent-harness/model-capabilities'

export type ReasoningEffort = string

export function browserSessionConfig(connection: ReasoningConnection | undefined,
  data: { model: string; reasoningEffort?: ReasoningEffort; harness?: 'ai-sdk' | 'pi' }, models: string[],
  info?: ModelInfo): WorkspaceAgentSessionConfigOption[] {
  const options: WorkspaceAgentSessionConfigOption[] = [{ id: 'model', name: 'Model', description: null, category: 'model', type: 'select',
    currentValue: data.model, options: models.map((value) => ({ type: 'option', value, name: value, description: null })) }]
  const reasoning = connection ? reasoningConfig(connection, info) : null
  if (reasoning?.levels.length) {
    const selected = data.reasoningEffort ?? 'default'
    options.push({ id: 'reasoning_effort', name: 'Reasoning effort', category: 'thought_level', type: 'select',
      description: reasoning.source === 'api' ? 'From this API’s model metadata.' : reasoning.source === 'connection'
        ? 'From your connection settings.' : 'Protocol defaults; this API does not publish model capabilities. Adjustable in connection settings.',
      currentValue: reasoning.levels.includes(selected) ? selected : 'default',
      options: [{ type: 'option', value: 'default', name: 'API default', description: 'Use the API’s default effort.' },
        ...reasoning.levels.map((value) => ({ type: 'option' as const, value,
          name: value === 'none' ? 'Off' : value.charAt(0).toUpperCase() + value.slice(1), description: null }))] })
  }
  return options
}

export function browserModelRequest(connection: ReasoningConnection & Pick<AgentModelConnection, 'thinking'>,
  data: { model: string; reasoningEffort?: ReasoningEffort }, info?: ModelInfo):
  Pick<ChatRequest, 'model' | 'thinking' | 'reasoning_effort' | 'reasoning'> {
  const request: Pick<ChatRequest, 'model' | 'thinking' | 'reasoning_effort' | 'reasoning'> = { model: data.model }
  const config = reasoningConfig(connection, info)
  if (!config) return request
  const effort = data.reasoningEffort ?? 'default'
  const explicit = effort !== 'default' && config.levels.includes(effort)
  if (config.api === 'thinking-effort') {
    if (connection.thinking !== 'default') request.thinking = { type: connection.thinking }
    if (explicit) {
      request.thinking = { type: effort === 'none' ? 'disabled' : 'enabled' }
      if (effort !== 'none') request.reasoning_effort = effort
    }
  } else if (config.api === 'nested') {
    if (explicit) request.reasoning = { effort }
    else if (connection.thinking !== 'default') request.reasoning = { enabled: connection.thinking === 'enabled' }
  } else if (explicit) request.reasoning_effort = effort
  return request
}
