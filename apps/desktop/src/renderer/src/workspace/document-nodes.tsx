import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, JSX, KeyboardEvent } from 'react'
import {
  IconAdjustmentsHorizontal,
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconBox,
  IconBraces,
  IconChevronDown,
  IconChevronRight,
  IconCodeDots,
  IconFileArrowRight,
  IconFileImport,
  IconFileTypeTs,
  IconGripVertical,
  IconHeading,
  IconList,
  IconListNumbers,
  IconMath,
  IconMessageCode,
  IconPilcrow,
  IconPlus,
  IconQuote,
  IconVariable,
  IconVocabulary
} from '@tabler/icons-react'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import type {
  DocumentNodeInsertRequest,
  DocumentNodeMoveOutcome,
  DocumentNodeMoveRequest
} from './use-document-nodes-controller'

interface DraggedNode {
  id: string
  moveScope: string
}

interface DropHint {
  targetId: string
  position: DocumentNodeMoveRequest['position']
}

export function DocumentNodesTree({
  nodes,
  filePath,
  sourceRevision,
  onNavigate,
  onPreview,
  onMove,
  onInsertBelow
}: {
  nodes: DocumentNode[]
  filePath: string
  sourceRevision: number
  onNavigate: (node: DocumentNode) => void
  onPreview: (range: SourceRange | null) => void
  onMove: (request: DocumentNodeMoveRequest) => Promise<DocumentNodeMoveOutcome>
  onInsertBelow: (request: DocumentNodeInsertRequest) => Promise<DocumentNodeMoveOutcome>
}): JSX.Element {
  const { t } = useI18n()
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(
    () => collectInitiallyExpandedNodeIds(nodes)
  )
  const [draggedNode, setDraggedNode] = useState<DraggedNode | null>(null)
  const [dropHint, setDropHint] = useState<DropHint | null>(null)
  const [movingNodeId, setMovingNodeId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const moveRequestIdRef = useRef(0)

  const nodeIdentity = useMemo(() => collectNodeIds(nodes).join('\u0000'), [nodes])
  useEffect(() => {
    setExpandedNodes(collectInitiallyExpandedNodeIds(nodes))
    setDraggedNode(null)
    setDropHint(null)
    setMovingNodeId(null)
  }, [nodeIdentity, nodes])

  useEffect(() => () => {
    moveRequestIdRef.current += 1
    onPreview(null)
  }, [onPreview])

  const requestMove = async (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ): Promise<void> => {
    if (
      movingNodeId ||
      !node.movable ||
      !target.movable ||
      node.id === target.id ||
      node.moveScope !== target.moveScope
    ) return
    const requestId = ++moveRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    const outcome = await onMove({
      filePath,
      sourceRevision,
      nodeId: node.id,
      targetId: target.id,
      position
    })
    if (moveRequestIdRef.current !== requestId) return
    setMovingNodeId(null)
    setNotice(createMoveNotice(outcome, t))
  }

  const requestInsertBelow = async (node: DocumentNode): Promise<void> => {
    if (movingNodeId || !node.movable) return
    const requestId = ++moveRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    const outcome = await onInsertBelow({ filePath, sourceRevision, range: node.range })
    if (moveRequestIdRef.current !== requestId) return
    setMovingNodeId(null)
    setNotice(createInsertNotice(outcome, t))
  }

  return (
    <div
      className="documentNodes"
      onMouseLeave={() => onPreview(null)}
      onDragEnd={() => {
        setDraggedNode(null)
        setDropHint(null)
      }}
    >
      <div className="documentNodesScope" title={t('nodes.orderHint')}>
        <IconFileTypeTs size={14} stroke={1.7} aria-hidden="true" />
        <span>{fileBasename(filePath)}</span>
        <small>{t('nodes.sourceOrder')}</small>
      </div>
      {notice ? (
        <p
          className="documentNodesNotice"
          data-kind={notice.kind}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.message}
        </p>
      ) : null}
      <div className="documentNodesTree" role="tree" aria-label={t('tool.nodes')}>
        <DocumentNodeLevel
          nodes={nodes}
          depth={0}
          expandedNodes={expandedNodes}
          draggedNode={draggedNode}
          dropHint={dropHint}
          movingNodeId={movingNodeId}
          onToggle={(nodeId) => setExpandedNodes((current) => toggleSetItem(current, nodeId))}
          onNavigate={onNavigate}
          onPreview={onPreview}
          onMove={(node, target, position) => void requestMove(node, target, position)}
          onInsertBelow={(node) => void requestInsertBelow(node)}
          onDragStart={(event, node) => {
            if (!node.movable || movingNodeId) {
              event.preventDefault()
              return
            }
            if (event.dataTransfer) {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', node.id)
            }
            setDraggedNode({ id: node.id, moveScope: node.moveScope })
            setNotice(null)
          }}
          onDragOver={(event, target) => {
            if (
              !draggedNode ||
              !target.movable ||
              draggedNode.id === target.id ||
              draggedNode.moveScope !== target.moveScope
            ) return
            event.preventDefault()
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
            const bounds = event.currentTarget.getBoundingClientRect()
            const position = event.clientY < bounds.top + bounds.height / 2
              ? 'before'
              : 'after'
            setDropHint({ targetId: target.id, position })
          }}
          onDragLeave={(event, target) => {
            if (
              dropHint?.targetId === target.id &&
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            ) setDropHint(null)
          }}
          onDrop={(event, target) => {
            event.preventDefault()
            const source = findDocumentNode(nodes, draggedNode?.id ?? '')
            const position = dropHint?.targetId === target.id
              ? dropHint.position
              : 'before'
            setDraggedNode(null)
            setDropHint(null)
            if (source) void requestMove(source, target, position)
          }}
        />
      </div>
    </div>
  )
}

function DocumentNodeLevel({
  nodes,
  depth,
  expandedNodes,
  draggedNode,
  dropHint,
  movingNodeId,
  onToggle,
  onNavigate,
  onPreview,
  onMove,
  onInsertBelow,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop
}: {
  nodes: DocumentNode[]
  depth: number
  expandedNodes: Set<string>
  draggedNode: DraggedNode | null
  dropHint: DropHint | null
  movingNodeId: string | null
  onToggle: (nodeId: string) => void
  onNavigate: (node: DocumentNode) => void
  onPreview: (range: SourceRange | null) => void
  onMove: (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ) => void
  onInsertBelow: (node: DocumentNode) => void
  onDragStart: (event: DragEvent<HTMLElement>, node: DocumentNode) => void
  onDragOver: (event: DragEvent<HTMLElement>, node: DocumentNode) => void
  onDragLeave: (event: DragEvent<HTMLElement>, node: DocumentNode) => void
  onDrop: (event: DragEvent<HTMLElement>, node: DocumentNode) => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <>
      {nodes.map((node, index) => {
        const hasChildren = node.children.length > 0
        const isExpanded = hasChildren && expandedNodes.has(node.id)
        const previous = nodes[index - 1]
        const next = nodes[index + 1]
        const canMoveUp = Boolean(
          node.movable && previous?.movable && previous.moveScope === node.moveScope
        )
        const canMoveDown = Boolean(
          node.movable && next?.movable && next.moveScope === node.moveScope
        )
        const NodeIcon = documentNodeIcon(node.kind)
        const nodeName = node.preview || documentNodeKindLabel(node.kind, t)
        const isMoving = movingNodeId === node.id
        return (
          <div
            className="documentNodeBranch"
            data-depth={depth}
            key={node.id}
            role="treeitem"
            aria-expanded={hasChildren ? isExpanded : undefined}
          >
            <div
              className="documentNodeRow"
              data-document-node-id={node.id}
              data-node-kind={node.kind}
              data-dragging={draggedNode?.id === node.id ? 'true' : 'false'}
              data-moving={isMoving ? 'true' : 'false'}
              data-drop-before={
                dropHint?.targetId === node.id && dropHint.position === 'before'
                  ? 'true'
                  : 'false'
              }
              data-drop-after={
                dropHint?.targetId === node.id && dropHint.position === 'after'
                  ? 'true'
                  : 'false'
              }
              draggable={node.movable && !movingNodeId}
              style={{ '--document-node-depth': depth } as CSSProperties}
              onMouseEnter={() => onPreview(node.range)}
              onFocus={() => onPreview(node.range)}
              onDragStart={(event) => onDragStart(event, node)}
              onDragOver={(event) => onDragOver(event, node)}
              onDragLeave={(event) => onDragLeave(event, node)}
              onDrop={(event) => onDrop(event, node)}
              onKeyDown={(event) => handleNodeKeyDown({
                event,
                node,
                previous,
                next,
                canMoveUp,
                canMoveDown,
                onMove,
                onInsertBelow
              })}
            >
              <span className="documentNodeRail" aria-hidden="true" />
              {hasChildren ? (
                <button
                  className="documentNodeDisclosure"
                  type="button"
                  title={t(isExpanded ? 'nodes.collapse' : 'nodes.expand', { name: nodeName })}
                  aria-label={t(isExpanded ? 'nodes.collapse' : 'nodes.expand', { name: nodeName })}
                  onClick={() => onToggle(node.id)}
                >
                  {isExpanded
                    ? <IconChevronDown size={13} stroke={1.8} />
                    : <IconChevronRight size={13} stroke={1.8} />}
                </button>
              ) : <span className="documentNodeDisclosureSpacer" />}
              <span className="documentNodeGrip" title={t('nodes.drag')} aria-hidden="true">
                {node.movable ? <IconGripVertical size={13} stroke={1.7} /> : null}
              </span>
              <button
                className="documentNodeSelect"
                type="button"
                title={node.preview}
                onClick={() => onNavigate(node)}
              >
                <NodeIcon size={14} stroke={1.7} aria-hidden="true" />
                <span>
                  <strong>{nodeName}</strong>
                  <small>
                    {documentNodeKindLabel(node.kind, t)}
                    <span aria-hidden="true"> · </span>
                    {t('nodes.line', { line: node.range.start.line + 1 })}
                  </small>
                </span>
              </button>
              <span className="documentNodeActions">
                <button
                  type="button"
                  data-node-insert="below"
                  disabled={!node.movable || Boolean(movingNodeId)}
                  title={t('nodes.addBelow', { name: nodeName })}
                  aria-label={t('nodes.addBelow', { name: nodeName })}
                  onClick={() => onInsertBelow(node)}
                >
                  <IconPlus size={12} stroke={1.8} />
                </button>
                <button
                  type="button"
                  data-node-move="up"
                  disabled={!canMoveUp || Boolean(movingNodeId)}
                  title={t('nodes.moveUp', { name: nodeName })}
                  aria-label={t('nodes.moveUp', { name: nodeName })}
                  onClick={() => previous && onMove(node, previous, 'before')}
                >
                  <IconArrowUp size={12} stroke={1.8} />
                </button>
                <button
                  type="button"
                  data-node-move="down"
                  disabled={!canMoveDown || Boolean(movingNodeId)}
                  title={t('nodes.moveDown', { name: nodeName })}
                  aria-label={t('nodes.moveDown', { name: nodeName })}
                  onClick={() => next && onMove(node, next, 'after')}
                >
                  <IconArrowDown size={12} stroke={1.8} />
                </button>
              </span>
            </div>
            {isExpanded ? (
              <div role="group">
                <DocumentNodeLevel
                  nodes={node.children}
                  depth={depth + 1}
                  expandedNodes={expandedNodes}
                  draggedNode={draggedNode}
                  dropHint={dropHint}
                  movingNodeId={movingNodeId}
                  onToggle={onToggle}
                  onNavigate={onNavigate}
                  onPreview={onPreview}
                  onMove={onMove}
                  onInsertBelow={onInsertBelow}
                  onDragStart={onDragStart}
                  onDragOver={onDragOver}
                  onDragLeave={onDragLeave}
                  onDrop={onDrop}
                />
              </div>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

function handleNodeKeyDown({
  event,
  node,
  previous,
  next,
  canMoveUp,
  canMoveDown,
  onMove,
  onInsertBelow
}: {
  event: KeyboardEvent<HTMLElement>
  node: DocumentNode
  previous: DocumentNode | undefined
  next: DocumentNode | undefined
  canMoveUp: boolean
  canMoveDown: boolean
  onMove: (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ) => void
  onInsertBelow: (node: DocumentNode) => void
}): void {
  if (!event.altKey) return
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    if (node.movable) onInsertBelow(node)
    return
  }
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'ArrowUp' && canMoveUp && previous) onMove(node, previous, 'before')
  if (event.key === 'ArrowDown' && canMoveDown && next) onMove(node, next, 'after')
}

function createMoveNotice(
  outcome: DocumentNodeMoveOutcome,
  t: ReturnType<typeof useI18n>['t']
): { kind: 'success' | 'error'; message: string } | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.moved') }
  }
  if (outcome.status === 'noop') return null
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.moveFailed') }
}

function createInsertNotice(
  outcome: DocumentNodeMoveOutcome,
  t: ReturnType<typeof useI18n>['t']
): { kind: 'success' | 'error'; message: string } | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.inserted') }
  }
  if (outcome.status === 'noop') return null
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.insertFailed') }
}

function documentNodeIcon(kind: DocumentNode['kind']): typeof IconPilcrow {
  if (kind === 'heading') return IconHeading
  if (kind === 'paragraph') return IconPilcrow
  if (kind === 'bulletItem') return IconList
  if (kind === 'numberedItem') return IconListNumbers
  if (kind === 'termItem') return IconVocabulary
  if (kind === 'equation') return IconMath
  if (kind === 'raw') return IconCodeDots
  if (kind === 'binding') return IconVariable
  if (kind === 'rule') return IconAdjustmentsHorizontal
  if (kind === 'import') return IconFileImport
  if (kind === 'include') return IconFileArrowRight
  if (kind === 'code') return IconBraces
  if (kind === 'content') return IconBox
  if (kind === 'comment') return IconMessageCode
  if (kind === 'error') return IconAlertTriangle
  return IconQuote
}

function documentNodeKindLabel(
  kind: DocumentNode['kind'],
  t: ReturnType<typeof useI18n>['t']
): string {
  return t(`nodes.kind.${kind}` as Parameters<typeof t>[0])
}

function collectInitiallyExpandedNodeIds(nodes: DocumentNode[], depth = 0): Set<string> {
  const expanded = new Set<string>()
  for (const node of nodes) {
    if (node.children.length > 0 && depth === 0) expanded.add(node.id)
    for (const childId of collectInitiallyExpandedNodeIds(node.children, depth + 1)) {
      expanded.add(childId)
    }
  }
  return expanded
}

function collectNodeIds(nodes: DocumentNode[]): string[] {
  return nodes.flatMap((node) => [node.id, ...collectNodeIds(node.children)])
}

function findDocumentNode(nodes: DocumentNode[], id: string): DocumentNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const child = findDocumentNode(node.children, id)
    if (child) return child
  }
  return null
}

function toggleSetItem(current: Set<string>, item: string): Set<string> {
  const next = new Set(current)
  if (next.has(item)) next.delete(item)
  else next.add(item)
  return next
}

function fileBasename(filePath: string): string {
  return filePath.split(/[\\/]/u).at(-1) || filePath
}
