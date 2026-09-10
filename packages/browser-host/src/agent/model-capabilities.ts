import { z } from 'zod'
import type { AgentModelConnection } from '@tylina/editor-host/agent-models'

const values = z.array(z.string().min(1).max(64)).max(64)
export const modelInfoSchema = z.object({ id: z.string().min(1).max(256), parameters: values.optional(),
  efforts: values.optional(), images: z.boolean().optional() })
export type ModelInfo = z.infer<typeof modelInfoSchema>
export type ReasoningConnection = Pick<AgentModelConnection, 'baseUrl' | 'reasoningApi' | 'reasoningLevels'>

/** Read documented /models extensions; missing or malformed metadata is not a negative capability. */
export function modelInfo(value: { id: string; supported_parameters?: unknown; reasoning_efforts?: unknown;
  reasoning?: { supported_efforts?: unknown } | null; architecture?: { input_modalities?: unknown } | null }): ModelInfo {
  const parameters = values.safeParse(value.supported_parameters), efforts = values.safeParse(value.reasoning?.supported_efforts ?? value.reasoning_efforts)
  const inputs = values.safeParse(value.architecture?.input_modalities)
  return { id: value.id, ...(parameters.success ? { parameters: parameters.data } : {}),
    ...(efforts.success ? { efforts: efforts.data } : {}), ...(inputs.success ? { images: inputs.data.includes('image') } : {}) }
}

/** Protocol defaults, never model identity tests. Explicit connection settings can override discovery. */
export function reasoningConfig(connection: ReasoningConnection, info?: ModelInfo) {
  let api = connection.reasoningApi ?? 'auto'
  if (api === 'auto') {
    if (info?.parameters !== undefined) {
      api = info.parameters.includes('reasoning') ? 'nested' : info.parameters.includes('reasoning_effort')
        ? info.parameters.includes('thinking') ? 'thinking-effort' : 'effort' : 'none'
    } else if (info?.efforts !== undefined) api = 'effort'
    else {
      const url = new URL(connection.baseUrl)
      // DeepSeek's documented Chat Completions protocol; /models currently supplies identifiers only.
      api = url.origin === 'https://api.deepseek.com' && ['', '/', '/v1', '/v1/'].includes(url.pathname)
        ? 'thinking-effort' : 'none'
    }
  }
  if (api === 'none') return null
  const levels = connection.reasoningLevels?.length ? connection.reasoningLevels : info?.efforts ??
    (api === 'thinking-effort' ? ['none', 'low', 'high', 'max'] : ['low', 'medium', 'high'])
  return { api, levels: [...new Set(levels)].filter((value) => value !== 'default'),
    source: connection.reasoningApi && connection.reasoningApi !== 'auto' || connection.reasoningLevels?.length
      ? 'connection' : info?.parameters !== undefined || info?.efforts !== undefined ? 'api' : 'protocol' }
}
