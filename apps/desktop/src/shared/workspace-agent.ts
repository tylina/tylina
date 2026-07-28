export const WORKSPACE_AGENT_CHANNELS = {
  create: 'tylina:workspace-agent:create',
  authenticate: 'tylina:workspace-agent:authenticate',
  prompt: 'tylina:workspace-agent:prompt',
  cancel: 'tylina:workspace-agent:cancel',
  close: 'tylina:workspace-agent:close',
  respondPermission: 'tylina:workspace-agent:respond-permission',
  event: 'tylina:workspace-agent:event',
  show: 'tylina:workspace-agent:show'
} as const

export type WorkspaceAgentSessionStatus =
  | 'connecting'
  | 'auth-required'
  | 'ready'
  | 'running'
  | 'cancelling'
  | 'error'
  | 'closed'

export interface WorkspaceAgentAuthMethod {
  id: string
  name: string
  description: string | null
}

export interface WorkspaceAgentSessionDescriptor {
  id: string
  title: string
  cwd: string
  agentName: string
  protocolVersion: number
  status: WorkspaceAgentSessionStatus
  authMethods: WorkspaceAgentAuthMethod[]
}

export interface CreateWorkspaceAgentRequest {
  workspaceRootPath: string
}

export interface WorkspaceAgentSessionRequest {
  sessionId: string
}

export interface WorkspaceAgentAuthenticateRequest extends WorkspaceAgentSessionRequest {
  methodId: string
}

export interface WorkspaceAgentPromptRequest extends WorkspaceAgentSessionRequest {
  prompt: string
}

export interface WorkspaceAgentPermissionResponse
  extends WorkspaceAgentSessionRequest {
  requestId: string
  optionId: string | null
}

export type WorkspaceAgentPermissionOptionKind =
  | 'allow_once'
  | 'allow_always'
  | 'reject_once'
  | 'reject_always'

export interface WorkspaceAgentPermissionOption {
  id: string
  name: string
  kind: WorkspaceAgentPermissionOptionKind
}

export type WorkspaceAgentToolKind =
  | 'read'
  | 'edit'
  | 'delete'
  | 'move'
  | 'search'
  | 'execute'
  | 'think'
  | 'fetch'
  | 'switch_mode'
  | 'other'

export type WorkspaceAgentToolStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'

export interface WorkspaceAgentLocation {
  path: string
  line: number | null
}

export interface WorkspaceAgentPlanEntry {
  content: string
  priority: 'high' | 'medium' | 'low'
  status: 'pending' | 'in_progress' | 'completed'
}

interface WorkspaceAgentEventBase {
  sessionId: string
  sequence: number
}

export type WorkspaceAgentEvent =
  | (WorkspaceAgentEventBase & {
      type: 'session-state'
      status: WorkspaceAgentSessionStatus
      error: string | null
      stopReason: string | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'session-info'
      title: string | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'user-message'
      text: string
    })
  | (WorkspaceAgentEventBase & {
      type: 'message-chunk'
      role: 'agent' | 'thought'
      messageId: string | null
      text: string
    })
  | (WorkspaceAgentEventBase & {
      type: 'tool-call'
      toolCallId: string
      title: string | null
      kind: WorkspaceAgentToolKind | null
      status: WorkspaceAgentToolStatus | null
      locations: WorkspaceAgentLocation[] | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'plan'
      entries: WorkspaceAgentPlanEntry[]
    })
  | (WorkspaceAgentEventBase & {
      type: 'usage'
      used: number
      size: number
      cost: { amount: number; currency: string } | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'permission'
      requestId: string
      toolCallId: string
      title: string
      kind: WorkspaceAgentToolKind | null
      options: WorkspaceAgentPermissionOption[]
    })

export interface WorkspaceAgentApi {
  create(request: CreateWorkspaceAgentRequest): Promise<WorkspaceAgentSessionDescriptor>
  authenticate(request: WorkspaceAgentAuthenticateRequest): Promise<void>
  prompt(request: WorkspaceAgentPromptRequest): Promise<void>
  cancel(request: WorkspaceAgentSessionRequest): Promise<void>
  close(request: WorkspaceAgentSessionRequest): Promise<void>
  respondPermission(request: WorkspaceAgentPermissionResponse): Promise<void>
  onEvent(handler: (event: WorkspaceAgentEvent) => void): () => void
  onShow(handler: () => void): () => void
}

const MAX_AGENT_PATH_LENGTH = 8192
const MAX_AGENT_ID_LENGTH = 256
const MAX_AGENT_PROMPT_LENGTH = 64 * 1024

export function normalizeWorkspaceAgentPath(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_AGENT_PATH_LENGTH
    ? value
    : null
}

export function normalizeWorkspaceAgentId(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_AGENT_ID_LENGTH
    ? value
    : null
}

export function normalizeWorkspaceAgentPrompt(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_AGENT_PROMPT_LENGTH) return null
  const prompt = value.trim()
  return prompt.length > 0 ? prompt : null
}
