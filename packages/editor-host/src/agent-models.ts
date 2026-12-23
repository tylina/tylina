/** Model connection metadata can be displayed; secrets are write-only and never enter a workspace. */
export interface AgentModelConnection {
  id: string
  name: string
  baseUrl: string
  model: string
  apiProtocol?: 'chat-completions' | 'responses'
  images: boolean
  thinking: 'default' | 'enabled' | 'disabled'
  reasoningApi?: 'auto' | 'none' | 'effort' | 'thinking-effort' | 'nested'
  reasoningLevels?: string[]
  keyStorage: 'tab' | 'browser' | 'session' | 'device'
  hasKey: boolean
  /** Removed connections retain their identity so their conversations can be recovered. */
  archived: boolean
}
export interface AgentModelConnectionInput extends Omit<AgentModelConnection, 'id' | 'hasKey' | 'archived'> {
  id: string | null
  /** Omit to retain an existing key at the exact same API base URL. */
  apiKey?: string
}
export interface AgentModelConnectionsApi {
  list(): Promise<AgentModelConnection[]>
  save(input: AgentModelConnectionInput): Promise<AgentModelConnection>
  remove(id: string): Promise<void>
  forgetKey(id: string): Promise<void>
  models(input: { id?: string; baseUrl: string; apiKey?: string }, signal?: AbortSignal): Promise<string[]>
  onChanged(handler: () => void): () => void
}
