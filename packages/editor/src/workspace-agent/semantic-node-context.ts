import type { DocumentNode } from '@tylina/document-intelligence'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentSemanticNodeAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'
import {
  createWorkspaceAgentSourceContextPath,
  MAX_WORKSPACE_AGENT_SOURCE_CONTEXT_LENGTH,
  workspaceAgentLineNumberAtOffset
} from './source-context'

const MAX_SEMANTIC_NODE_CONTEXT_ID_LENGTH = 8192
const MAX_SEMANTIC_NODE_CONTEXT_PREVIEW_LENGTH = 8192

export function createWorkspaceAgentSemanticNodeContext({
  workspaceRootPath,
  workspaceSourceRevision,
  filePath,
  source,
  node,
  selectionRequestId
}: {
  workspaceRootPath: string
  workspaceSourceRevision: number
  filePath: string
  source: string
  node: DocumentNode
  selectionRequestId: number
}): WorkspaceAgentAutomaticContext | null {
  const startOffset = node.range.start.offset
  const endOffset = node.range.end.offset
  if (
    node.sourceRevision !== workspaceSourceRevision ||
    createWorkspacePathKey(node.range.filePath) !==
      createWorkspacePathKey(filePath) ||
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset <= startOffset ||
    endOffset > source.length ||
    node.id.length === 0 ||
    node.id.length > MAX_SEMANTIC_NODE_CONTEXT_ID_LENGTH ||
    node.preview.length > MAX_SEMANTIC_NODE_CONTEXT_PREVIEW_LENGTH ||
    !Number.isSafeInteger(selectionRequestId) ||
    selectionRequestId < 0
  ) {
    return null
  }
  const selectedSource = source.slice(startOffset, endOffset)
  if (
    selectedSource.length === 0 ||
    selectedSource.length > MAX_WORKSPACE_AGENT_SOURCE_CONTEXT_LENGTH
  ) {
    return null
  }
  const attachment: WorkspaceAgentSemanticNodeAttachment = {
    kind: 'semantic-node',
    filePath: createWorkspaceAgentSourceContextPath({
      workspaceRootPath,
      filePath
    }),
    nodeId: node.id,
    nodeKind: node.kind,
    sourceRevision: node.sourceRevision,
    startLine: workspaceAgentLineNumberAtOffset(source, startOffset),
    endLine: workspaceAgentLineNumberAtOffset(source, endOffset - 1),
    preview: node.preview,
    source: selectedSource
  }
  return {
    key: `semantic-node:${workspaceSourceRevision}:${selectionRequestId}:${
      node.id
    }`,
    attachment
  }
}
