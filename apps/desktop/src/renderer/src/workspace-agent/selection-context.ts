import { useCallback, useMemo, useState } from 'react'
import type { SourceRange } from '@tylina/document-intelligence'

import {
  createWorkspacePathBasename,
  createWorkspacePathRelative
} from '../../../shared/workspace-path'
import type {
  WorkspaceAgentSelectionAttachment
} from '../../../shared/workspace-agent'
import type { EditorState } from '../editor/state'
import {
  createSourceSelectionForRange
} from '../editor/source-pane'

const MAX_SELECTION_CONTEXT_SOURCE_LENGTH = 128 * 1024

export function useWorkspaceAgentSelectionBridge({
  workspace,
  selectedSourceRange
}: {
  workspace: EditorState['workspace']
  selectedSourceRange: SourceRange | null
}): {
  sourceSelection: { start: number; end: number } | null
  selectedSourceText: string | null
  context: WorkspaceAgentSelectionAttachment | null
  openRequestId: number
  requestOpen(): void
} {
  const projection = useMemo(() => {
    const filePath = selectedSourceRange?.filePath ?? null
    const source = filePath ? workspace.files[filePath]?.contents : undefined
    if (!filePath || source === undefined) {
      return {
        sourceSelection: null,
        selectedSourceText: null,
        context: null
      }
    }
    const sourceSelection = createSourceSelectionForRange({
      source,
      mainFilePath: filePath,
      selectedSourceRange
    })
    const selectedSourceText = sourceSelection &&
      sourceSelection.start !== sourceSelection.end
      ? source.slice(sourceSelection.start, sourceSelection.end)
      : null
    return {
      sourceSelection,
      selectedSourceText,
      context: sourceSelection
        ? createWorkspaceAgentSelectionContext({
            workspaceRootPath: workspace.rootPath,
            filePath,
            source,
            startOffset: sourceSelection.start,
            endOffset: sourceSelection.end
          })
        : null
    }
  }, [
    selectedSourceRange,
    workspace.files,
    workspace.rootPath
  ])
  const [openRequestId, setOpenRequestId] = useState(0)
  const requestOpen = useCallback(() => {
    setOpenRequestId((current) => current + 1)
  }, [])
  return {
    ...projection,
    openRequestId,
    requestOpen
  }
}

export function createWorkspaceAgentSelectionContext({
  workspaceRootPath,
  filePath,
  source,
  startOffset,
  endOffset
}: {
  workspaceRootPath: string
  filePath: string
  source: string
  startOffset: number
  endOffset: number
}): WorkspaceAgentSelectionAttachment | null {
  if (
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset <= startOffset ||
    endOffset > source.length
  ) {
    return null
  }
  const selectedSource = source.slice(startOffset, endOffset)
  if (
    selectedSource.length === 0 ||
    selectedSource.length > MAX_SELECTION_CONTEXT_SOURCE_LENGTH
  ) {
    return null
  }
  const relativePath = createWorkspacePathRelative({
    rootPath: workspaceRootPath,
    path: filePath
  })
  return {
    kind: 'selection',
    filePath: relativePath || createWorkspacePathBasename(filePath) || filePath,
    startLine: lineNumberAtOffset(source, startOffset),
    endLine: lineNumberAtOffset(source, endOffset - 1),
    source: selectedSource
  }
}

function lineNumberAtOffset(source: string, offset: number): number {
  let line = 1
  for (let index = 0; index < offset; index += 1) {
    if (source.charCodeAt(index) === 10) line += 1
  }
  return line
}
