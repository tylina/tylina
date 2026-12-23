import { z } from 'zod'

export const modelConnectionMetadata = z.object({ id: z.uuid(), name: z.string().trim().min(1).max(80), baseUrl: z.string().max(2048),
  model: z.string().trim().min(1).max(256), images: z.boolean(), thinking: z.enum(['default', 'enabled', 'disabled']),
  apiProtocol: z.enum(['chat-completions', 'responses']).optional(),
  reasoningApi: z.enum(['auto', 'none', 'effort', 'thinking-effort', 'nested']).optional(),
  reasoningLevels: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
  archived: z.boolean().default(false) })

export function validateModelKey(value: string): string {
  const key = value.trim()
  if (!key || key.length > 8192 || key.includes('\r') || key.includes('\n')) throw new Error('Enter a valid API key')
  return key
}
