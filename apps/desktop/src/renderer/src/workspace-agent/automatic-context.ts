import type {
  WorkspaceAgentPromptAttachment
} from '../../../shared/workspace-agent'

export interface WorkspaceAgentAutomaticContext {
  key: string
  attachment: WorkspaceAgentPromptAttachment
}
