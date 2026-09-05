import type { RefObject } from 'react'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type {
  WorkspaceAgentInsertionPointAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'

import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type {
  MonacoWorkspaceSourceRepository
} from '../editor/source-repository/monaco-workspace-source-repository'
import type { QuickInsertInvocation } from './model'
import {
  createWorkspaceAgentInsertionPointContext
} from '../workspace-agent/insertion-context'
import {
  QuickInsertRuntime,
  type QuickInsertRuntimeProps
} from './runtime'
import { useDocumentReuseController } from './use-document-reuse-controller'

type ConnectedQuickInsertRuntimeProps = Omit<
  QuickInsertRuntimeProps,
  | 'activeSurface'
  | 'documentReuse'
  | 'openRequestId'
  | 'openRequestInvocation'
  | 'defaultInvocation'
  | 'onOpenAgent'
> & {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorStateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
  documentSourceCommands: RefObject<DocumentSourceCommands | null>
  request: {
    id: number
    invocation: QuickInsertInvocation
    defaultInvocation: QuickInsertInvocation
  }
  onOpenAgent?(
    attachment: WorkspaceAgentInsertionPointAttachment,
    skillId?: WorkspaceAgentSkillId
  ): void
}

export function ConnectedQuickInsertRuntime({
  documentIntelligence,
  editorStateRef,
  sourceRepository,
  documentSourceCommands,
  request,
  onOpenAgent,
  ...runtimeProps
}: ConnectedQuickInsertRuntimeProps) {
  const documentReuse = useDocumentReuseController({
    api: documentIntelligence,
    editorStateRef,
    sourceRepository,
    documentSourceCommands
  })

  return (
    <QuickInsertRuntime
      {...runtimeProps}
      openRequestId={request.id}
      openRequestInvocation={request.invocation}
      defaultInvocation={request.defaultInvocation}
      documentReuse={documentReuse}
      activeSurface={editorStateRef.current.activeEditingSurface}
      onOpenAgent={onOpenAgent
        ? (skillId) => {
            const attachment = createWorkspaceAgentInsertionPointContext(
              editorStateRef.current
            )
            if (!attachment) return false
            onOpenAgent(attachment, skillId ?? undefined)
            return true
          }
        : undefined}
    />
  )
}
