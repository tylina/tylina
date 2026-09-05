import type {
  DocumentNode,
  SourceRange
} from '@tylina/document-intelligence'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type { EditorState } from '../editor/state'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'
import {
  createWorkspaceAgentSemanticNodeContext
} from './semantic-node-context'

interface SelectedSemanticNode {
  node: DocumentNode
  requestId: number
}

export function useWorkspaceAgentSemanticNodeContext({
  workspace,
  selectedSourceRange
}: {
  workspace: EditorState['workspace']
  selectedSourceRange: SourceRange | null
}): {
  context: WorkspaceAgentAutomaticContext | null
  selectNode(node: DocumentNode): void
} {
  const [selection, setSelection] = useState<SelectedSemanticNode | null>(null)
  const requestIdRef = useRef(0)
  const isCurrent = selection
    ? isWorkspaceAgentSemanticNodeSelectionCurrent({
        node: selection.node,
        workspaceSourceRevision: workspace.sourceRevision,
        selectedSourceRange
      })
    : false
  const context = useMemo(() => {
    if (!selection || !isCurrent) return null
    const filePath = selection.node.range.filePath
    const source = workspace.files[filePath]?.contents
    if (source === undefined) return null
    return createWorkspaceAgentSemanticNodeContext({
      workspaceRootPath: workspace.rootPath,
      workspaceSourceRevision: workspace.sourceRevision,
      filePath,
      source,
      node: selection.node,
      selectionRequestId: selection.requestId
    })
  }, [
    isCurrent,
    selection,
    workspace.files,
    workspace.rootPath,
    workspace.sourceRevision
  ])
  useEffect(() => {
    if (!selection || isCurrent) return
    setSelection((current) => current === selection ? null : current)
  }, [isCurrent, selection])
  const selectNode = useCallback((node: DocumentNode): void => {
    requestIdRef.current += 1
    setSelection({
      node,
      requestId: requestIdRef.current
    })
  }, [])
  return { context, selectNode }
}

export function isWorkspaceAgentSemanticNodeSelectionCurrent({
  node,
  workspaceSourceRevision,
  selectedSourceRange
}: {
  node: DocumentNode
  workspaceSourceRevision: number
  selectedSourceRange: SourceRange | null
}): boolean {
  return Boolean(
    selectedSourceRange &&
    node.sourceRevision === workspaceSourceRevision &&
    createWorkspacePathKey(node.range.filePath) ===
      createWorkspacePathKey(selectedSourceRange.filePath) &&
    node.range.start.offset === selectedSourceRange.start.offset &&
    node.range.end.offset === selectedSourceRange.end.offset
  )
}
