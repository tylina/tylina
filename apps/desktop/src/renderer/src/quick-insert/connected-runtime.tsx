import type { RefObject } from 'react'
import type { TylinaApi } from '../../../shared/document-intelligence'

import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type {
  MonacoWorkspaceSourceRepository
} from '../editor/source-repository/monaco-workspace-source-repository'
import type { QuickInsertInvocation } from './model'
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
}

export function ConnectedQuickInsertRuntime({
  documentIntelligence,
  editorStateRef,
  sourceRepository,
  documentSourceCommands,
  request,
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
    />
  )
}
