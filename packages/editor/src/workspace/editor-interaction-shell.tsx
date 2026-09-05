import type {
  ClipboardEventHandler,
  JSX,
  ReactNode
} from 'react'

import type { WorkspaceTerminalApi } from '@tylina/editor-host/workspace-terminal'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentSelectionAttachment
} from '@tylina/editor-host/workspace-agent'
import type { ExternalEditTransitionPreviewPatch } from '../editor/state'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryReviewTarget
} from '../history/open-request'
import type {
  WorkspaceAgentAttachmentCandidate
} from '../workspace-agent/attachments'
import type {
  WorkspaceAgentLinkNavigationEntry
} from '../workspace-agent/link-navigation'
import type {
  WorkspaceAgentDocumentContext
} from '../workspace-agent/document-context-model'
import type {
  WorkspaceAgentOpenRequest
} from '../workspace-agent/selection-context'
import type {
  WorkspaceAgentAutomaticContext
} from '../workspace-agent/automatic-context'
import { ConnectedWorkspaceTerminalLayout } from '../workspace-terminal/runtime'
import { ExternalEditTransitionStatus } from './external-edit-transition-status'

export function EditorInteractionShell({
  terminalApi,
  agentApi,
  agentSelectionContext,
  agentAutomaticContext,
  agentOpenRequest,
  workspaceAgentAttachmentCandidates = [],
  workspaceAgentLinkEntries = [],
  workspaceAgentDocumentContext,
  workspaceAgentHistoryContext,
  workspaceRootPath,
  resolvedTheme,
  onShowWorkspaceHistory,
  onLocateWorkspaceEntry,
  onOpenWorkspaceSource,
  onManageAgentConnections,
  onAgentOpenChange,
  onTerminalOpenChange,
  onTerminalMaximizedChange,
  externalEditTransition,
  onCopy,
  onCut,
  onPaste,
  children
}: {
  terminalApi?: WorkspaceTerminalApi
  agentApi?: WorkspaceAgentApi
  agentSelectionContext: WorkspaceAgentSelectionAttachment | null
  agentAutomaticContext?: WorkspaceAgentAutomaticContext | null
  agentOpenRequest: WorkspaceAgentOpenRequest
  workspaceAgentAttachmentCandidates?: WorkspaceAgentAttachmentCandidate[]
  workspaceAgentLinkEntries?: WorkspaceAgentLinkNavigationEntry[]
  workspaceAgentDocumentContext?: WorkspaceAgentDocumentContext | null
  workspaceAgentHistoryContext?: WorkspaceHistoryCaptureContext
  workspaceRootPath: string
  resolvedTheme: 'light' | 'dark'
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
  onLocateWorkspaceEntry?(path: string): void
  onOpenWorkspaceSource?(path: string): void
  onManageAgentConnections?(): void
  onAgentOpenChange(isOpen: boolean): void
  onTerminalOpenChange(isOpen: boolean): void
  onTerminalMaximizedChange(isMaximized: boolean): void
  externalEditTransition: ExternalEditTransitionPreviewPatch | null
  onCopy: ClipboardEventHandler<HTMLDivElement>
  onCut: ClipboardEventHandler<HTMLDivElement>
  onPaste: ClipboardEventHandler<HTMLDivElement>
  children: ReactNode
}): JSX.Element {
  const locked = externalEditTransition !== null
  const blockPrimaryInteraction = (event: {
    target: EventTarget | null
    preventDefault(): void
    stopPropagation(): void
  }): boolean => {
    if (
      !locked ||
      !(event.target instanceof Element) ||
      !event.target.closest('.workspaceTerminalPrimary')
    ) {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  return (
    <div
      className="editorShell"
      data-external-edit-transition={locked ? 'true' : undefined}
      onBeforeInputCapture={blockPrimaryInteraction}
      onKeyDownCapture={blockPrimaryInteraction}
      onCopyCapture={onCopy}
      onCutCapture={(event) => {
        if (!blockPrimaryInteraction(event)) onCut(event)
      }}
      onPasteCapture={(event) => {
        if (!blockPrimaryInteraction(event)) onPaste(event)
      }}
    >
      <ConnectedWorkspaceTerminalLayout
        api={terminalApi}
        agentApi={agentApi}
        agentSelectionContext={agentSelectionContext}
        agentAutomaticContext={agentAutomaticContext}
        agentOpenRequest={agentOpenRequest}
        workspaceAgentAttachmentCandidates={workspaceAgentAttachmentCandidates}
        workspaceAgentLinkEntries={workspaceAgentLinkEntries}
        workspaceAgentDocumentContext={workspaceAgentDocumentContext}
        workspaceAgentHistoryContext={workspaceAgentHistoryContext}
        workspaceRootPath={workspaceRootPath}
        resolvedTheme={resolvedTheme}
        onShowWorkspaceHistory={onShowWorkspaceHistory}
        onLocateWorkspaceEntry={onLocateWorkspaceEntry}
        onOpenWorkspaceSource={onOpenWorkspaceSource}
        onManageAgentConnections={onManageAgentConnections}
        onAgentOpenChange={onAgentOpenChange}
        onOpenChange={onTerminalOpenChange}
        onMaximizedChange={onTerminalMaximizedChange}
        primaryInteractionLocked={locked}
        primaryOverlay={externalEditTransition
          ? <ExternalEditTransitionStatus transition={externalEditTransition} />
          : null}
      >
        {children}
      </ConnectedWorkspaceTerminalLayout>
    </div>
  )
}
