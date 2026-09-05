import type {
  WorkspaceAgentAttachmentSummary,
  WorkspaceAgentCommand,
  WorkspaceAgentEvent,
  WorkspaceAgentLocation,
  WorkspaceAgentPermissionOption,
  WorkspaceAgentPlanEntry,
  WorkspaceAgentUsage,
  WorkspaceAgentSessionConfigOption,
  WorkspaceAgentSessionDescriptor,
  WorkspaceAgentSessionRestoration,
  WorkspaceAgentSessionStatus,
  WorkspaceAgentToolDetails,
  WorkspaceAgentToolKind,
  WorkspaceAgentToolStatus
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillInvocation
} from '@tylina/editor-host/workspace-agent-skills'

const MAX_TRANSCRIPT_MESSAGE_LENGTH = 1024 * 1024

export type WorkspaceAgentTranscriptItem =
  | {
      id: string
      type: 'message'
      role: 'user' | 'agent' | 'thought'
      messageId: string | null
      text: string
      skill: WorkspaceAgentSkillInvocation | null
      attachments: WorkspaceAgentAttachmentSummary[]
    }
  | {
      id: string
      type: 'tool'
      toolCallId: string
      title: string
      kind: WorkspaceAgentToolKind | null
      status: WorkspaceAgentToolStatus | null
      locations: WorkspaceAgentLocation[]
      details?: WorkspaceAgentToolDetails
    }
  | {
      id: string
      type: 'permission'
      requestId: string
      toolCallId: string
      title: string
      kind: WorkspaceAgentToolKind | null
      options: WorkspaceAgentPermissionOption[]
      selectedOptionId: string | null | undefined
    }

export interface WorkspaceAgentViewState {
  sessionId: string
  title: string
  cwd: string
  agentName: string
  status: WorkspaceAgentSessionStatus
  lastSequence: number
  error: string | null
  stopReason: string | null
  disconnected: boolean
  reconnectable: boolean
  promptRetryable: boolean
  configOptions: WorkspaceAgentSessionConfigOption[]
  commands: WorkspaceAgentCommand[]
  restoration: WorkspaceAgentSessionRestoration | null
  plan: WorkspaceAgentPlanEntry[]
  usage: WorkspaceAgentUsage | null
  transcript: WorkspaceAgentTranscriptItem[]
}

export type WorkspaceAgentViewAction =
  | { type: 'event'; event: WorkspaceAgentEvent }
  | {
      type: 'permission-resolved'
      requestId: string
      optionId: string | null
    }

export function createWorkspaceAgentViewState(
  descriptor: WorkspaceAgentSessionDescriptor
): WorkspaceAgentViewState {
  return {
    sessionId: descriptor.id,
    title: descriptor.title,
    cwd: descriptor.cwd,
    agentName: descriptor.agentName,
    status: descriptor.status,
    lastSequence: 0,
    error: null,
    stopReason: null,
    disconnected: descriptor.disconnected,
    reconnectable: descriptor.reconnectable,
    promptRetryable: false,
    configOptions: descriptor.configOptions,
    commands: descriptor.commands,
    restoration: descriptor.restoration,
    plan: [],
    usage: descriptor.usage,
    transcript: []
  }
}

export function reduceWorkspaceAgentView(
  state: WorkspaceAgentViewState,
  action: WorkspaceAgentViewAction
): WorkspaceAgentViewState {
  if (action.type === 'permission-resolved') {
    return {
      ...state,
      transcript: state.transcript.map((item) =>
        item.type === 'permission' && item.requestId === action.requestId
          ? { ...item, selectedOptionId: action.optionId }
          : item
      )
    }
  }

  const event = action.event
  if (
    event.sessionId !== state.sessionId ||
    event.sequence <= state.lastSequence
  ) {
    return state
  }
  const nextBase = { ...state, lastSequence: event.sequence }
  switch (event.type) {
    case 'session-state':
      return {
        ...nextBase,
        status: event.status,
        error: event.error,
        stopReason: event.stopReason,
        disconnected: event.disconnected,
        reconnectable: event.reconnectable,
        promptRetryable: event.promptRetryable === true
      }
    case 'session-info':
      return {
        ...nextBase,
        title: event.title?.trim() || state.agentName
      }
    case 'config-options':
      return { ...nextBase, configOptions: event.options }
    case 'commands':
      return { ...nextBase, commands: event.commands }
    case 'session-restoration':
      return { ...nextBase, restoration: event.restoration }
    case 'user-message':
      return {
        ...nextBase,
        transcript: [
          ...state.transcript,
          {
            id: `user:${event.sequence}`,
            type: 'message',
            role: 'user',
            messageId: null,
            text: event.text,
            skill: event.skill,
            attachments: event.attachments
          }
        ]
      }
    case 'message-chunk':
      return {
        ...nextBase,
        transcript: appendMessageChunk(state.transcript, event)
      }
    case 'tool-call':
      return {
        ...nextBase,
        transcript: updateToolCall(state.transcript, event)
      }
    case 'permission':
      return {
        ...nextBase,
        transcript: [
          ...state.transcript,
          {
            id: `permission:${event.requestId}`,
            type: 'permission',
            requestId: event.requestId,
            toolCallId: event.toolCallId,
            title: event.title,
            kind: event.kind,
            options: event.options,
            selectedOptionId: undefined
          }
        ]
      }
    case 'plan':
      return { ...nextBase, plan: event.entries }
    case 'usage':
      return { ...nextBase, usage: event.usage }
  }
}

function appendMessageChunk(
  transcript: WorkspaceAgentTranscriptItem[],
  event: Extract<WorkspaceAgentEvent, { type: 'message-chunk' }>
): WorkspaceAgentTranscriptItem[] {
  const last = transcript.at(-1)
  if (
    last?.type === 'message' &&
    last.role === event.role &&
    last.messageId === event.messageId
  ) {
    return [
      ...transcript.slice(0, -1),
      {
        ...last,
        text: `${last.text}${event.text}`.slice(-MAX_TRANSCRIPT_MESSAGE_LENGTH)
      }
    ]
  }
  return [
    ...transcript,
    {
      id: `message:${event.messageId ?? event.sequence}`,
      type: 'message',
        role: event.role,
        messageId: event.messageId,
        text: event.text,
        skill: null,
        attachments: []
      }
  ]
}

function updateToolCall(
  transcript: WorkspaceAgentTranscriptItem[],
  event: Extract<WorkspaceAgentEvent, { type: 'tool-call' }>
): WorkspaceAgentTranscriptItem[] {
  const index = transcript.findIndex(
    (item) => item.type === 'tool' && item.toolCallId === event.toolCallId
  )
  if (index < 0) {
    return [
      ...transcript,
      {
        id: `tool:${event.toolCallId}`,
        type: 'tool',
        toolCallId: event.toolCallId,
        title: event.title?.trim() || 'Agent action',
        kind: event.kind,
        status: event.status,
        locations: event.locations ?? [],
        details: mergeToolDetails(undefined, event.details)
      }
    ]
  }
  const current = transcript[index]
  if (current.type !== 'tool') return transcript
  const next = [...transcript]
  next[index] = {
    ...current,
    title: event.title?.trim() || current.title,
    kind: event.kind ?? current.kind,
    status: event.status ?? current.status,
    locations: event.locations ?? current.locations,
    details: mergeToolDetails(current.details, event.details)
  }
  return next
}

function mergeToolDetails(
  current: WorkspaceAgentToolDetails | undefined,
  update: WorkspaceAgentToolDetails | undefined
): WorkspaceAgentToolDetails | undefined {
  if (!update) return current
  const next = { ...current }
  for (const key of ['input', 'content', 'output'] as const) {
    if (!Object.hasOwn(update, key)) continue
    const value = update[key]
    if (value) next[key] = value
    else delete next[key]
  }
  return Object.keys(next).length > 0 ? next : undefined
}
