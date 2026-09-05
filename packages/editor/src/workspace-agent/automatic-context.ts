import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'

export interface WorkspaceAgentAutomaticContext {
  key: string
  attachment: WorkspaceAgentPromptAttachment
}

export interface WorkspaceAgentAutomaticContextState {
  observedKey: string | null
  dismissedKey: string | null
}

export function createWorkspaceAgentAutomaticContextState():
WorkspaceAgentAutomaticContextState {
  return {
    observedKey: null,
    dismissedKey: null
  }
}

export function reconcileWorkspaceAgentAutomaticContext(
  state: WorkspaceAgentAutomaticContextState,
  context: WorkspaceAgentAutomaticContext | null | undefined
): WorkspaceAgentAutomaticContextState {
  const key = context?.key ?? null
  if (state.dismissedKey === null) return state
  if (state.observedKey === key) return state
  return {
    observedKey: key,
    dismissedKey: null
  }
}

export function dismissWorkspaceAgentAutomaticContext(
  state: WorkspaceAgentAutomaticContextState,
  context: WorkspaceAgentAutomaticContext | null | undefined
): WorkspaceAgentAutomaticContextState {
  if (!context) return state
  if (
    state.observedKey === context.key &&
    state.dismissedKey === context.key
  ) {
    return state
  }
  return {
    observedKey: context.key,
    dismissedKey: context.key
  }
}

export function resolveWorkspaceAgentAutomaticAttachment(
  state: WorkspaceAgentAutomaticContextState,
  context: WorkspaceAgentAutomaticContext | null | undefined
): WorkspaceAgentPromptAttachment | null {
  if (!context) return null
  return state.observedKey === context.key &&
    state.dismissedKey === context.key
    ? null
    : context.attachment
}
