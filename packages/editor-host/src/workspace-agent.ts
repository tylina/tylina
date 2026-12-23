import {
  DOCUMENT_NODE_KINDS,
  type DocumentNodeKind
} from '@tylina/document-intelligence'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from './virtual-workspace-path'
import type {
  WorkspaceAgentSkillInvocation
} from './workspace-agent-skills'

export const WORKSPACE_AGENT_CHANNELS = {
  listAgents: 'tylina:workspace-agent:list-agents',
  listConfiguredAgents: 'tylina:workspace-agent:list-configured-agents',
  saveConfiguredAgent: 'tylina:workspace-agent:save-configured-agent',
  removeConfiguredAgent: 'tylina:workspace-agent:remove-configured-agent',
  testAgentConnection: 'tylina:workspace-agent:test-agent-connection',
  listConfiguredMcpServers:
    'tylina:workspace-agent:list-configured-mcp-servers',
  saveConfiguredMcpServer:
    'tylina:workspace-agent:save-configured-mcp-server',
  removeConfiguredMcpServer:
    'tylina:workspace-agent:remove-configured-mcp-server',
  testMcpServerConnection:
    'tylina:workspace-agent:test-mcp-server-connection',
  mcpServersChanged: 'tylina:workspace-agent:mcp-servers-changed',
  managedSkillsList: 'tylina:workspace-agent:managed-skills:list',
  managedSkillsReview: 'tylina:workspace-agent:managed-skills:review',
  managedSkillsChoose: 'tylina:workspace-agent:managed-skills:choose',
  managedSkillsPrepare: 'tylina:workspace-agent:managed-skills:prepare',
  managedSkillsCommit: 'tylina:workspace-agent:managed-skills:commit',
  managedSkillsSetEnabled: 'tylina:workspace-agent:managed-skills:set-enabled',
  managedSkillsSetTrust: 'tylina:workspace-agent:managed-skills:set-trust',
  managedSkillsRemove: 'tylina:workspace-agent:managed-skills:remove',
  catalogChanged: 'tylina:workspace-agent:catalog-changed',
  create: 'tylina:workspace-agent:create',
  listSessions: 'tylina:workspace-agent:list-sessions',
  restoreSession: 'tylina:workspace-agent:restore-session',
  deleteSession: 'tylina:workspace-agent:delete-session',
  reconnect: 'tylina:workspace-agent:reconnect',
  authenticate: 'tylina:workspace-agent:authenticate',
  prompt: 'tylina:workspace-agent:prompt',
  cancel: 'tylina:workspace-agent:cancel',
  close: 'tylina:workspace-agent:close',
  setConfigOption: 'tylina:workspace-agent:set-config-option',
  respondPermission: 'tylina:workspace-agent:respond-permission',
  event: 'tylina:workspace-agent:event',
  setPanelOpen: 'tylina:workspace-agent:set-panel-open',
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

export interface WorkspaceAgentSessionCapabilities {
  listSessions: boolean
  loadSession: boolean
  resumeSession: boolean
  deleteSession: boolean
}

export interface WorkspaceAgentSessionRestoration {
  mode: 'loaded' | 'resumed'
  truncated: boolean
}

export interface WorkspaceAgentCommand {
  name: string
  description: string
  inputHint: string | null
}

export interface WorkspaceAgentContextUsage {
  kind?: 'context'
  used: number
  size: number
  cost: { amount: number; currency: string } | null
}

export interface WorkspaceAgentTokenUsage { input: number; output: number; total: number }
export interface WorkspaceAgentRequestUsage {
  kind: 'requests'
  last: WorkspaceAgentTokenUsage & { model: string }
  session: WorkspaceAgentTokenUsage & { attempts: number; reported: number; complete: boolean }
  cost: null
}
export type WorkspaceAgentUsage = WorkspaceAgentContextUsage | WorkspaceAgentRequestUsage

export interface WorkspaceAgentSessionDescriptor {
  id: string
  agentSessionId: string | null
  agentId: string
  title: string
  workspaceRootPath: string
  cwd: string
  workspaceLabel?: string
  agentName: string
  protocolVersion: number
  status: WorkspaceAgentSessionStatus
  disconnected: boolean
  reconnectable: boolean
  authMethods: WorkspaceAgentAuthMethod[]
  capabilities: WorkspaceAgentSessionCapabilities
  configOptions: WorkspaceAgentSessionConfigOption[]
  commands: WorkspaceAgentCommand[]
  usage: WorkspaceAgentUsage | null
  restoration: WorkspaceAgentSessionRestoration | null
}

export interface CreateWorkspaceAgentRequest {
  workspaceRootPath: string
  agentId?: string
  mainFileRelativePath?: string | null
}

export type WorkspaceAgentCatalogSource =
  | 'bundled'
  | 'detected'
  | 'configured'

export interface WorkspaceAgentCatalogEntry {
  /** Model-backed built-in harness and executable ACP agents share the picker. */
  kind?: 'model' | 'process'
  id: string
  name: string
  description: string | null
  source: WorkspaceAgentCatalogSource
  launchHint: string | null
}

export interface WorkspaceAgentCatalog {
  defaultAgentId: string | null
  agents: WorkspaceAgentCatalogEntry[]
}

export interface WorkspaceAgentConfiguredAgent {
  id: string
  name: string
  command: string
  args: string[]
  available: boolean
}

export interface WorkspaceAgentConfiguredAgentInput {
  id: string | null
  name: string
  command: string
  args: string[]
}

export interface WorkspaceAgentRemoveConfiguredAgentRequest {
  id: string
}

export interface WorkspaceAgentTestConnectionRequest {
  agentId: string
}

export interface WorkspaceAgentConnectionTestResult {
  agentName: string
  protocolVersion: number
  authenticationRequired: boolean
}

export interface WorkspaceAgentConfiguredMcpServer {
  id: string
  name: string
  command: string
  args: string[]
  enabled: boolean
  available: boolean
}

export interface WorkspaceAgentConfiguredMcpServerInput {
  id: string | null
  name: string
  command: string
  args: string[]
  enabled: boolean
}

export interface WorkspaceAgentRemoveConfiguredMcpServerRequest {
  id: string
}

export interface WorkspaceAgentTestMcpServerConnectionRequest {
  serverId: string
}

export interface WorkspaceAgentMcpConnectionTestResult {
  serverName: string
  toolCount: number
}

export interface WorkspaceAgentSessionRequest {
  sessionId: string
}

export interface WorkspaceAgentListSessionsRequest
  extends WorkspaceAgentSessionRequest {
  cursor?: string | null
}

export interface WorkspaceAgentStoredSession {
  agentSessionId: string
  title: string | null
  updatedAt: string | null
  localSessionId: string | null
}

export interface WorkspaceAgentListSessionsResponse {
  sessions: WorkspaceAgentStoredSession[]
  nextCursor: string | null
  canRestore: boolean
  restoresHistory: boolean
  canDelete: boolean
}

export interface WorkspaceAgentRestoreSessionRequest {
  sourceSessionId: string
  agentSessionId: string
}

export interface WorkspaceAgentDeleteSessionRequest {
  sourceSessionId: string
  agentSessionId: string
}

export interface WorkspaceAgentAuthenticateRequest extends WorkspaceAgentSessionRequest {
  methodId: string
}

export interface WorkspaceAgentSelectionAttachment {
  kind: 'selection'
  filePath: string
  startLine: number
  endLine: number
  source: string
}

export interface WorkspaceAgentInsertionPointAttachment {
  kind: 'insertion-point'
  filePath: string
  line: number
  column: number
  sourceBefore: string
  sourceAfter: string
}

export interface WorkspaceAgentSemanticNodeAttachment {
  kind: 'semantic-node'
  filePath: string
  nodeId: string
  nodeKind: DocumentNodeKind
  sourceRevision: number
  startLine: number
  endLine: number
  preview: string
  source: string
}

export interface WorkspaceAgentWorkspaceEntryAttachment {
  kind: 'workspace-entry'
  path: string
  entryKind: 'file' | 'folder'
}

export type WorkspaceAgentPromptAttachment =
  | WorkspaceAgentSelectionAttachment
  | WorkspaceAgentInsertionPointAttachment
  | WorkspaceAgentSemanticNodeAttachment
  | WorkspaceAgentWorkspaceEntryAttachment

export type WorkspaceAgentAttachmentSummary =
  | {
      kind: 'selection'
      filePath: string
      startLine: number
      endLine: number
      characterCount: number
    }
  | {
      kind: 'insertion-point'
      filePath: string
      line: number
      column: number
    }
  | {
      kind: 'semantic-node'
      filePath: string
      nodeId: string
      nodeKind: DocumentNodeKind
      sourceRevision: number
      startLine: number
      endLine: number
      characterCount: number
    }
  | WorkspaceAgentWorkspaceEntryAttachment

export interface WorkspaceAgentPromptRequest extends WorkspaceAgentSessionRequest {
  prompt: string
  skill?: WorkspaceAgentSkillInvocation
  attachments?: WorkspaceAgentPromptAttachment[]
}

export interface WorkspaceAgentPermissionResponse
  extends WorkspaceAgentSessionRequest {
  requestId: string
  optionId: string | null
}

export interface WorkspaceAgentSessionConfigValue {
  value: string
  name: string
  description: string | null
}

export type WorkspaceAgentSessionConfigSelectItem =
  | ({
      type: 'option'
    } & WorkspaceAgentSessionConfigValue)
  | {
      type: 'group'
      id: string
      name: string
      options: WorkspaceAgentSessionConfigValue[]
    }

interface WorkspaceAgentSessionConfigOptionBase {
  id: string
  name: string
  description: string | null
  category: string | null
}

export type WorkspaceAgentSessionConfigOption =
  | (WorkspaceAgentSessionConfigOptionBase & {
      type: 'select'
      currentValue: string
      options: WorkspaceAgentSessionConfigSelectItem[]
    })
  | (WorkspaceAgentSessionConfigOptionBase & {
      type: 'boolean'
      currentValue: boolean
    })

export interface WorkspaceAgentSetConfigOptionRequest
  extends WorkspaceAgentSessionRequest {
  configId: string
  value: string | boolean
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

export interface WorkspaceAgentToolDetails {
  input?: string | null
  content?: string | null
  output?: string | null
}

export type WorkspaceAgentToolReceiptValue =
  | null
  | boolean
  | number
  | string
  | WorkspaceAgentToolReceiptValue[]
  | { [key: string]: WorkspaceAgentToolReceiptValue }

export interface WorkspaceAgentToolReceipt {
  command?: string
  args?: { [key: string]: WorkspaceAgentToolReceiptValue }
  structuredContent?: { [key: string]: WorkspaceAgentToolReceiptValue }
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
      disconnected: boolean
      reconnectable: boolean
      promptRetryable?: boolean
    })
  | (WorkspaceAgentEventBase & {
      type: 'session-info'
      title: string | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'config-options'
      options: WorkspaceAgentSessionConfigOption[]
    })
  | (WorkspaceAgentEventBase & {
      type: 'commands'
      commands: WorkspaceAgentCommand[]
    })
  | (WorkspaceAgentEventBase & {
      type: 'session-restoration'
      restoration: WorkspaceAgentSessionRestoration
    })
  | (WorkspaceAgentEventBase & {
      type: 'user-message'
      text: string
      skill: WorkspaceAgentSkillInvocation | null
      attachments: WorkspaceAgentAttachmentSummary[]
    })
  | (WorkspaceAgentEventBase & {
      type: 'message-chunk'
      role: 'user' | 'agent' | 'thought'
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
      details?: WorkspaceAgentToolDetails
      receipt?: WorkspaceAgentToolReceipt
    })
  | (WorkspaceAgentEventBase & {
      type: 'plan'
      entries: WorkspaceAgentPlanEntry[]
    })
  | (WorkspaceAgentEventBase & {
      type: 'usage'
      usage: WorkspaceAgentUsage | null
    })
  | (WorkspaceAgentEventBase & {
      type: 'permission'
      requestId: string
      toolCallId: string
      title: string
      kind: WorkspaceAgentToolKind | null
      options: WorkspaceAgentPermissionOption[]
    })

export type WorkspaceAgentRestoreSessionResponse =
  | {
      status: 'restored'
      descriptor: WorkspaceAgentSessionDescriptor
      replayEvents: WorkspaceAgentEvent[]
    }
  | {
      status: 'already-open'
      sessionId: string
    }

export interface WorkspaceAgentApi {
  manageExternalConnection?(request: import('./external-agent-connection').ExternalAgentConnectionRequest): Promise<void>
  /** Absent on native hosts that support both process configuration surfaces. */
  configuration?: { agentProcesses: boolean; mcpProcesses: boolean }
  modelConnections?: import('./agent-models').AgentModelConnectionsApi
  savedSessions?: import('./agent-saved-sessions').WorkspaceAgentSavedSessionsApi
  managedSkills?: import('./managed-skills').ManagedSkillsApi
  listAgents(): Promise<WorkspaceAgentCatalog>
  listConfiguredAgents(): Promise<WorkspaceAgentConfiguredAgent[]>
  saveConfiguredAgent(
    request: WorkspaceAgentConfiguredAgentInput
  ): Promise<WorkspaceAgentConfiguredAgent>
  removeConfiguredAgent(
    request: WorkspaceAgentRemoveConfiguredAgentRequest
  ): Promise<void>
  testAgentConnection(
    request: WorkspaceAgentTestConnectionRequest
  ): Promise<WorkspaceAgentConnectionTestResult>
  listConfiguredMcpServers(): Promise<WorkspaceAgentConfiguredMcpServer[]>
  saveConfiguredMcpServer(
    request: WorkspaceAgentConfiguredMcpServerInput
  ): Promise<WorkspaceAgentConfiguredMcpServer>
  removeConfiguredMcpServer(
    request: WorkspaceAgentRemoveConfiguredMcpServerRequest
  ): Promise<void>
  testMcpServerConnection(
    request: WorkspaceAgentTestMcpServerConnectionRequest
  ): Promise<WorkspaceAgentMcpConnectionTestResult>
  create(request: CreateWorkspaceAgentRequest): Promise<WorkspaceAgentSessionDescriptor>
  listSessions(
    request: WorkspaceAgentListSessionsRequest
  ): Promise<WorkspaceAgentListSessionsResponse>
  restoreSession(
    request: WorkspaceAgentRestoreSessionRequest
  ): Promise<WorkspaceAgentRestoreSessionResponse>
  deleteSession(request: WorkspaceAgentDeleteSessionRequest): Promise<void>
  /** Optional host-owned local export; the browser provides a sanitized session log. */
  downloadSessionLog?(request: WorkspaceAgentSessionRequest): Promise<void>
  reconnect(
    request: WorkspaceAgentSessionRequest
  ): Promise<WorkspaceAgentSessionDescriptor>
  authenticate(request: WorkspaceAgentAuthenticateRequest): Promise<void>
  prompt(request: WorkspaceAgentPromptRequest): Promise<void>
  cancel(request: WorkspaceAgentSessionRequest): Promise<void>
  close(request: WorkspaceAgentSessionRequest): Promise<void>
  setConfigOption(request: WorkspaceAgentSetConfigOptionRequest): Promise<void>
  respondPermission(request: WorkspaceAgentPermissionResponse): Promise<void>
  onCatalogChanged(handler: () => void): () => void
  onMcpServersChanged(handler: () => void): () => void
  onEvent(handler: (event: WorkspaceAgentEvent) => void): () => void
  onSetPanelOpen(handler: (isOpen: boolean) => void): () => void
  onShow(handler: () => void): () => void
}

const MAX_AGENT_PATH_LENGTH = 8192
const MAX_AGENT_ID_LENGTH = 256
const MAX_AGENT_CURSOR_LENGTH = 8192
const MAX_AGENT_PROMPT_LENGTH = 64 * 1024
const MAX_AGENT_SELECTION_SOURCE_LENGTH = 128 * 1024
const MAX_AGENT_INSERTION_CONTEXT_FRAGMENT_LENGTH = 2048
const MAX_AGENT_SEMANTIC_NODE_ID_LENGTH = 8192
const MAX_AGENT_SEMANTIC_NODE_PREVIEW_LENGTH = 8192
const MAX_AGENT_LINE_NUMBER = 100_000_000
const MAX_AGENT_CONFIGURATION_NAME_LENGTH = 80
const MAX_AGENT_CONFIGURATION_ARGUMENTS = 64
const MAX_AGENT_CONFIGURATION_ARGUMENT_LENGTH = 8192
export const MAX_WORKSPACE_AGENT_PROMPT_ATTACHMENTS = 24
const MAX_AGENT_SELECTION_ATTACHMENTS_SOURCE_LENGTH = 256 * 1024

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

export function normalizeWorkspaceAgentCursor(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_AGENT_CURSOR_LENGTH
    ? value
    : null
}

export function normalizeWorkspaceAgentConfiguredAgentInput(
  value: unknown
): WorkspaceAgentConfiguredAgentInput | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentConfiguredAgentInput>
  const id = candidate.id === null
    ? null
    : normalizeWorkspaceAgentId(candidate.id)
  const name = typeof candidate.name === 'string'
    ? candidate.name.trim()
    : ''
  const command = typeof candidate.command === 'string'
    ? candidate.command.trim()
    : ''
  if (
    (candidate.id !== null && !id) ||
    name.length === 0 ||
    name.length > MAX_AGENT_CONFIGURATION_NAME_LENGTH ||
    command.length === 0 ||
    command.length > MAX_AGENT_PATH_LENGTH ||
    command.includes('\u0000') ||
    !Array.isArray(candidate.args) ||
    candidate.args.length > MAX_AGENT_CONFIGURATION_ARGUMENTS
  ) {
    return null
  }
  const args: string[] = []
  for (const argument of candidate.args) {
    if (
      typeof argument !== 'string' ||
      argument.length > MAX_AGENT_CONFIGURATION_ARGUMENT_LENGTH ||
      argument.includes('\u0000')
    ) {
      return null
    }
    args.push(argument)
  }
  return { id, name, command, args }
}

export function normalizeWorkspaceAgentConfiguredMcpServerInput(
  value: unknown
): WorkspaceAgentConfiguredMcpServerInput | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentConfiguredMcpServerInput>
  const normalized = normalizeWorkspaceAgentConfiguredAgentInput({
    id: candidate.id,
    name: candidate.name,
    command: candidate.command,
    args: candidate.args
  })
  if (!normalized || typeof candidate.enabled !== 'boolean') return null
  return {
    ...normalized,
    enabled: candidate.enabled
  }
}

export function normalizeWorkspaceAgentPrompt(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_AGENT_PROMPT_LENGTH) return null
  const prompt = value.trim()
  return prompt.length > 0 ? prompt : null
}

export function normalizeWorkspaceAgentSelectionAttachment(
  value: unknown
): WorkspaceAgentSelectionAttachment | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentSelectionAttachment>
  const filePath = normalizeWorkspaceAgentPath(candidate.filePath)
  if (
    candidate.kind !== 'selection' ||
    !filePath ||
    !isCanonicalVirtualWorkspaceRelativePath(filePath) ||
    !isAgentLineNumber(candidate.startLine) ||
    !isAgentLineNumber(candidate.endLine) ||
    candidate.endLine < candidate.startLine ||
    typeof candidate.source !== 'string' ||
    candidate.source.length === 0 ||
    candidate.source.length > MAX_AGENT_SELECTION_SOURCE_LENGTH
  ) {
    return null
  }
  return {
    kind: 'selection',
    filePath,
    startLine: candidate.startLine,
    endLine: candidate.endLine,
    source: candidate.source
  }
}

export function normalizeWorkspaceAgentInsertionPointAttachment(
  value: unknown
): WorkspaceAgentInsertionPointAttachment | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentInsertionPointAttachment>
  const filePath = normalizeWorkspaceAgentPath(candidate.filePath)
  if (
    candidate.kind !== 'insertion-point' ||
    !filePath ||
    !isCanonicalVirtualWorkspaceRelativePath(filePath) ||
    !isAgentLineNumber(candidate.line) ||
    !isAgentLineNumber(candidate.column) ||
    typeof candidate.sourceBefore !== 'string' ||
    candidate.sourceBefore.length > MAX_AGENT_INSERTION_CONTEXT_FRAGMENT_LENGTH ||
    typeof candidate.sourceAfter !== 'string' ||
    candidate.sourceAfter.length > MAX_AGENT_INSERTION_CONTEXT_FRAGMENT_LENGTH
  ) {
    return null
  }
  return {
    kind: 'insertion-point',
    filePath,
    line: candidate.line,
    column: candidate.column,
    sourceBefore: candidate.sourceBefore,
    sourceAfter: candidate.sourceAfter
  }
}

export function normalizeWorkspaceAgentSemanticNodeAttachment(
  value: unknown
): WorkspaceAgentSemanticNodeAttachment | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentSemanticNodeAttachment>
  const filePath = normalizeWorkspaceAgentPath(candidate.filePath)
  if (
    candidate.kind !== 'semantic-node' ||
    !filePath ||
    !isCanonicalVirtualWorkspaceRelativePath(filePath) ||
    typeof candidate.nodeId !== 'string' ||
    candidate.nodeId.length === 0 ||
    candidate.nodeId.length > MAX_AGENT_SEMANTIC_NODE_ID_LENGTH ||
    !DOCUMENT_NODE_KINDS.includes(candidate.nodeKind as DocumentNodeKind) ||
    !isAgentSourceRevision(candidate.sourceRevision) ||
    !isAgentLineNumber(candidate.startLine) ||
    !isAgentLineNumber(candidate.endLine) ||
    candidate.endLine < candidate.startLine ||
    typeof candidate.preview !== 'string' ||
    candidate.preview.length > MAX_AGENT_SEMANTIC_NODE_PREVIEW_LENGTH ||
    typeof candidate.source !== 'string' ||
    candidate.source.length === 0 ||
    candidate.source.length > MAX_AGENT_SELECTION_SOURCE_LENGTH
  ) {
    return null
  }
  return {
    kind: 'semantic-node',
    filePath,
    nodeId: candidate.nodeId,
    nodeKind: candidate.nodeKind as DocumentNodeKind,
    sourceRevision: candidate.sourceRevision,
    startLine: candidate.startLine,
    endLine: candidate.endLine,
    preview: candidate.preview,
    source: candidate.source
  }
}

export function normalizeWorkspaceAgentWorkspaceEntryAttachment(
  value: unknown
): WorkspaceAgentWorkspaceEntryAttachment | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentWorkspaceEntryAttachment>
  const path = normalizeWorkspaceAgentPath(candidate.path)
  if (
    candidate.kind !== 'workspace-entry' ||
    !path ||
    !isCanonicalVirtualWorkspaceRelativePath(path) ||
    (candidate.entryKind !== 'file' && candidate.entryKind !== 'folder')
  ) {
    return null
  }
  return {
    kind: 'workspace-entry',
    path,
    entryKind: candidate.entryKind
  }
}

export function normalizeWorkspaceAgentPromptAttachments(
  value: unknown
): WorkspaceAgentPromptAttachment[] | null {
  if (
    !Array.isArray(value) ||
    value.length > MAX_WORKSPACE_AGENT_PROMPT_ATTACHMENTS
  ) {
    return null
  }
  const attachments: WorkspaceAgentPromptAttachment[] = []
  const seen = new Set<string>()
  let sourceSnapshotLength = 0
  for (const valueAttachment of value) {
    const attachment = normalizeWorkspaceAgentSelectionAttachment(valueAttachment) ??
      normalizeWorkspaceAgentInsertionPointAttachment(valueAttachment) ??
      normalizeWorkspaceAgentSemanticNodeAttachment(valueAttachment) ??
      normalizeWorkspaceAgentWorkspaceEntryAttachment(valueAttachment)
    if (!attachment) return null
    if (
      attachment.kind === 'selection' ||
      attachment.kind === 'semantic-node'
    ) {
      sourceSnapshotLength += attachment.source.length
    } else if (attachment.kind === 'insertion-point') {
      sourceSnapshotLength +=
        attachment.sourceBefore.length + attachment.sourceAfter.length
    }
    if (sourceSnapshotLength > MAX_AGENT_SELECTION_ATTACHMENTS_SOURCE_LENGTH) {
      return null
    }
    const key = createWorkspaceAgentAttachmentKey(attachment)
    if (seen.has(key)) continue
    seen.add(key)
    attachments.push(attachment)
  }
  return attachments
}

function isAgentSourceRevision(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
}

function isAgentLineNumber(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_AGENT_LINE_NUMBER
}

function createWorkspaceAgentAttachmentKey(
  attachment: WorkspaceAgentPromptAttachment
): string {
  if (attachment.kind === 'selection') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.startLine}:${
      attachment.endLine
    }`
  }
  if (attachment.kind === 'insertion-point') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.line}:${
      attachment.column
    }`
  }
  if (attachment.kind === 'semantic-node') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.nodeId}:${
      attachment.sourceRevision
    }`
  }
  return `${attachment.kind}:${attachment.entryKind}:${attachment.path}`
}
