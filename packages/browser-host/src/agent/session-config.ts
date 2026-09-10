import type { AgentModelConnection } from '@tylina/editor-host/agent-models'
import type { WorkspaceAgentSessionConfigOption } from '@tylina/editor-host/workspace-agent'
import type { ChatRequest } from './protocol'
import { supportsDeepseekReasoningEffort, supportsPiHarness } from './model-capabilities'

export const reasoningEfforts = ['default', 'none', 'low', 'high', 'max'] as const
export type ReasoningEffort = typeof reasoningEfforts[number]

// /models only advertises identifiers. These capabilities come from the provider's documented API,
// not the user-facing connection name or a model-name substring guess.
// https://api-docs.deepseek.com/guides/thinking_mode/
export const supportsReasoningEffort = supportsDeepseekReasoningEffort

export function browserSessionConfig(connection: Pick<AgentModelConnection, 'baseUrl'> | undefined,
  data: { model: string; reasoningEffort?: ReasoningEffort; harness?: 'ai-sdk' | 'pi' }, models: string[],
  harness?: { canChange: boolean }): WorkspaceAgentSessionConfigOption[] {
  if (data.harness === 'pi' && connection) models = models.filter((model) => supportsPiHarness(connection.baseUrl, model))
  const options: WorkspaceAgentSessionConfigOption[] = [{ id: 'model', name: 'Model', description: null, category: 'model', type: 'select',
    currentValue: data.model, options: models.map((value) => ({ type: 'option', value, name: value, description: null })) }]
  if (connection && supportsReasoningEffort(connection.baseUrl, data.model)) {
    options.push({ id: 'reasoning_effort', name: 'Reasoning effort', category: 'thought_level', type: 'select',
      description: 'Applies to the next response. Higher effort can take more time and tokens.', currentValue: data.reasoningEffort ?? 'default',
      options: [
        { value: 'default', name: 'API default', description: 'Use this connection’s thinking setting and the API’s default effort.' },
        { value: 'none', name: 'Off', description: 'Disable thinking for this conversation.' },
        { value: 'low', name: 'Low', description: 'Light reasoning for simple tasks.' },
        { value: 'high', name: 'High', description: 'The provider’s default reasoning level.' },
        { value: 'max', name: 'Max', description: 'More reasoning for complex tasks.' }
      ].map((option) => ({ ...option, type: 'option' })) })
  }
  if (harness && connection && supportsPiHarness(connection.baseUrl, data.model)) options.push({
    id: 'harness', name: 'Agent harness', description: harness.canChange ? 'Choose the runtime for this new conversation.' :
      'This conversation keeps its original runtime. Start a new conversation to choose another.', category: 'harness', type: 'select',
    currentValue: data.harness ?? 'ai-sdk', options: [
      { type: 'option' as const, value: 'pi', name: 'Pi', description: 'Durable AgentHarness sessions in this browser.' },
      { type: 'option' as const, value: 'ai-sdk', name: 'AI SDK', description: 'The compatible browser Agent runtime.' }
    ].filter((item) => harness.canChange || item.value === (data.harness ?? 'ai-sdk'))
  })
  return options
}

export function browserModelRequest(connection: Pick<AgentModelConnection, 'baseUrl' | 'thinking'>,
  data: { model: string; reasoningEffort?: ReasoningEffort }): Pick<ChatRequest, 'model' | 'thinking' | 'reasoning_effort'> {
  const request: Pick<ChatRequest, 'model' | 'thinking' | 'reasoning_effort'> = { model: data.model,
    ...(connection.thinking === 'default' ? {} : { thinking: { type: connection.thinking } }) }
  const effort = data.reasoningEffort ?? 'default'
  if (supportsReasoningEffort(connection.baseUrl, data.model) && effort !== 'default') {
    request.thinking = { type: effort === 'none' ? 'disabled' : 'enabled' }
    if (effort !== 'none') request.reasoning_effort = effort
  }
  return request
}
