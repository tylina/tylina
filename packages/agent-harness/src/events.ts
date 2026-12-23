import type { ToolResult } from '@tylina/agent-tools/registry'
import type { ChatDelta, ChatToolCall, ChatUsage } from './protocol'

export type AgentTurnEvent = { type: 'delta'; response: number; delta: ChatDelta } |
  { type: 'usage'; usage: ChatUsage | null } |
  { type: 'tool'; call: ChatToolCall; historyId?: string; status: 'running' | 'completed' | 'failed'; result?: ToolResult } |
  { type: 'image-delivery'; historyIds?: string[]; toolCallIds?: string[] } |
  { type: 'verification'; instruction: string }
