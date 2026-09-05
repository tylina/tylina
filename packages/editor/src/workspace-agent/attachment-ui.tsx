import IconFile from '@tabler/icons-react/dist/esm/icons/IconFile.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconFilePencil from '@tabler/icons-react/dist/esm/icons/IconFilePencil.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import IconHierarchy3 from '@tabler/icons-react/dist/esm/icons/IconHierarchy3.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { JSX } from 'react'

import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentAttachmentSummary,
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function AgentComposerAttachment({
  attachment,
  onRemove
}: {
  attachment: WorkspaceAgentPromptAttachment
  onRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  const isSelection = attachment.kind === 'selection'
  const isInsertion = attachment.kind === 'insertion-point'
  const isSemanticNode = attachment.kind === 'semantic-node'
  const path = attachment.kind === 'workspace-entry'
    ? attachment.path
    : attachment.filePath
  const name = createWorkspacePathBasename(path) || path
  const detail = isSelection
    ? createSelectionPreview(attachment.source)
    : isInsertion
      ? t('agent.insertionPointDetail')
    : isSemanticNode
      ? t('agent.semanticNodeDetail', {
          kind: attachment.nodeKind,
          preview: attachment.preview
        })
    : `${attachment.path} · ${
        t(attachment.entryKind === 'folder'
          ? 'agent.attachmentFolder'
          : 'agent.attachmentFile')
      }`
  return (
    <div
      className="workspaceAgentComposerContext"
      data-kind={attachment.kind}
      title={detail}
    >
      <span className="workspaceAgentComposerContextIcon" aria-hidden="true">
        <AgentAttachmentIcon attachment={attachment} size={14} />
      </span>
      <span className="workspaceAgentComposerContextText">
        <strong>
          {isSelection
            ? formatSelectionLocation(attachment, t)
            : isInsertion
              ? formatInsertionLocation(attachment, t)
              : isSemanticNode
                ? formatSelectionLocation(attachment, t)
              : name}
        </strong>
        <small>{detail}</small>
      </span>
      <button
        type="button"
        aria-label={t('agent.removeAttachment', { name })}
        title={t('agent.removeAttachment', { name })}
        onClick={onRemove}
      >
        <IconX size={13} stroke={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}

export function AgentAttachmentIcon({
  attachment,
  size
}: {
  attachment: WorkspaceAgentPromptAttachment | WorkspaceAgentAttachmentSummary
  size: number
}): JSX.Element {
  if (attachment.kind === 'selection') {
    return <IconFilePencil size={size} stroke={1.7} />
  }
  if (attachment.kind === 'insertion-point') {
    return <IconFilePlus size={size} stroke={1.7} />
  }
  if (attachment.kind === 'semantic-node') {
    return <IconHierarchy3 size={size} stroke={1.7} />
  }
  return attachment.entryKind === 'folder'
    ? <IconFolder size={size} stroke={1.7} />
    : <IconFile size={size} stroke={1.7} />
}

export function formatSelectionLocation(
  context: {
    filePath: string
    startLine: number
    endLine: number
  },
  t: ReturnType<typeof useI18n>['t']
): string {
  const fileName = createWorkspacePathBasename(context.filePath) || context.filePath
  return context.startLine === context.endLine
    ? t('agent.selectionLocationLine', {
        file: fileName,
        line: context.startLine
      })
    : t('agent.selectionLocationLines', {
        file: fileName,
        start: context.startLine,
        end: context.endLine
      })
}

export function formatInsertionLocation(
  context: {
    filePath: string
    line: number
  },
  t: ReturnType<typeof useI18n>['t']
): string {
  const fileName =
    createWorkspacePathBasename(context.filePath) || context.filePath
  return t('agent.insertionLocationLine', {
    file: fileName,
    line: context.line
  })
}

export function createAttachmentKey(
  attachment: WorkspaceAgentPromptAttachment | WorkspaceAgentAttachmentSummary
): string {
  if (attachment.kind === 'selection') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.startLine}:${
      attachment.endLine
    }`
  }
  if (attachment.kind === 'insertion-point') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.line}:${
      attachment.column
    }`
  }
  if (attachment.kind === 'semantic-node') {
    return `${attachment.kind}:${attachment.filePath}:${attachment.nodeId}:${
      attachment.sourceRevision
    }`
  }
  return `${attachment.kind}:${attachment.entryKind}:${attachment.path}`
}

function createSelectionPreview(source: string): string {
  let lineStart = 0
  while (lineStart <= source.length) {
    const lineEnd = source.indexOf('\n', lineStart)
    const line = source.slice(
      lineStart,
      lineEnd < 0 ? source.length : lineEnd
    ).trim()
    if (line.length > 0) {
      return line.length <= 90 ? line : `${line.slice(0, 89)}…`
    }
    if (lineEnd < 0) break
    lineStart = lineEnd + 1
  }
  return ''
}
