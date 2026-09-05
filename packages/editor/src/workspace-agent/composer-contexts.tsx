import type { JSX } from 'react'

import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillTarget
} from '@tylina/editor-host/workspace-agent-skills'
import {
  AgentComposerAttachment,
  createAttachmentKey
} from './attachment-ui'
import { WorkspaceAgentDocumentContextPanel } from './document-context'
import type {
  WorkspaceAgentDocumentContext,
  WorkspaceAgentDocumentContextEntry
} from './document-context-model'
import { SelectedWorkspaceAgentSkill } from './skill-picker'

export function WorkspaceAgentComposerContexts({
  promptSkillId,
  skillTarget,
  documentContext,
  dismissedDocumentContextEntryKeys,
  documentContextUpdateAvailable,
  promptAttachments,
  disabled,
  onRemoveSkill,
  onDismissDocumentContextEntry,
  onRestoreDocumentContext,
  onUpdateDocumentContext,
  onRemoveAttachment
}: {
  promptSkillId: WorkspaceAgentSkillId | null
  skillTarget: WorkspaceAgentSkillTarget
  documentContext: WorkspaceAgentDocumentContext | null
  dismissedDocumentContextEntryKeys: ReadonlySet<string>
  documentContextUpdateAvailable: boolean
  promptAttachments: WorkspaceAgentPromptAttachment[]
  disabled: boolean
  onRemoveSkill(): void
  onDismissDocumentContextEntry(
    entry: WorkspaceAgentDocumentContextEntry
  ): void
  onRestoreDocumentContext(): void
  onUpdateDocumentContext(): void
  onRemoveAttachment(attachment: WorkspaceAgentPromptAttachment): void
}): JSX.Element | null {
  if (!promptSkillId && !documentContext && promptAttachments.length === 0) {
    return null
  }
  return (
    <div className="workspaceAgentComposerContexts">
      {promptSkillId ? (
        <SelectedWorkspaceAgentSkill
          id={promptSkillId}
          target={skillTarget}
          onRemove={onRemoveSkill}
        />
      ) : null}
      {documentContext ? (
        <WorkspaceAgentDocumentContextPanel
          context={documentContext}
          dismissedEntryKeys={dismissedDocumentContextEntryKeys}
          updateAvailable={documentContextUpdateAvailable}
          disabled={disabled}
          onDismiss={onDismissDocumentContextEntry}
          onRestore={onRestoreDocumentContext}
          onUpdate={onUpdateDocumentContext}
        />
      ) : null}
      {promptAttachments.map((attachment) => (
        <AgentComposerAttachment
          key={createAttachmentKey(attachment)}
          attachment={attachment}
          onRemove={() => onRemoveAttachment(attachment)}
        />
      ))}
    </div>
  )
}
