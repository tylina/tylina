import type { DocumentVisualTarget, WorkspaceState } from '../index'
import { convertDocumentVisualTargetResponse } from './document-visual-target-response'
import type {
  DocumentVisualTargetRequest,
  SidecarQuery
} from './sidecar-request'

export async function queryDocumentVisualTarget(
  runQuery: (query: SidecarQuery) => Promise<unknown>,
  workspace: WorkspaceState,
  request: DocumentVisualTargetRequest
): Promise<DocumentVisualTarget | null> {
  const response = await runQuery({
    kind: 'documentTargetOnAdjacentVisualLine',
    ...request
  })
  return convertDocumentVisualTargetResponse(workspace, response)
}
