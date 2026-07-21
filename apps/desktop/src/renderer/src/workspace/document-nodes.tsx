import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, JSX, KeyboardEvent } from 'react'
import {
  IconChevronDown,
  IconChevronRight,
  IconFileTypeTs,
  IconGripVertical,
  IconDots
} from '@tabler/icons-react'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import {
  DocumentNodeContextMenu,
  type DocumentNodeContextMenuState
} from './document-node-context-menu'
import {
  addSetItems,
  collectDocumentNodeEntries,
  collectInitiallyExpandedNodeIds,
  collectNodeIds,
  collectVisibleNodeIds,
  documentNodeIcon,
  documentNodeKindLabel,
  fileBasename,
  findDocumentNode,
  findSelectedDocumentNode,
  isListDocumentNode,
  readDocumentNodeSource,
  toggleSetItem
} from './document-node-tree-model'
import type {
  DocumentNodeDuplicateRequest,
  DocumentNodeInsertRequest,
  DocumentNodeLensOutcome,
  DocumentNodeLensRequest,
  DocumentNodeMoveOutcome,
  DocumentNodeMoveRequest
} from './use-document-nodes-controller'
import type { DocumentNodeHierarchyRequest } from './use-document-node-hierarchy-controller'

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
  source,
  sourceRevision,
  selectedSourceRange,
  onNavigate,
  onPreview,
  onCopy,
  onOpenInLens,
  onPreviewMove,
  onCancelMovePreview,
  onMove,
  onChangeHierarchy,
  onDuplicateBelow,
  onInsertBelow
}: {
  nodes: DocumentNode[]
  filePath: string
  source: string
  sourceRevision: number
  selectedSourceRange: SourceRange | null
  onNavigate: (node: DocumentNode) => void
  onPreview: (range: SourceRange | null) => void
  onCopy: (text: string) => void
  onOpenInLens: (request: DocumentNodeLensRequest) => Promise<DocumentNodeLensOutcome>
  onPreviewMove: (request: DocumentNodeMoveRequest) => Promise<void>
  onCancelMovePreview: () => void
  onMove: (request: DocumentNodeMoveRequest) => Promise<DocumentNodeMoveOutcome>
  onChangeHierarchy: (
    request: DocumentNodeHierarchyRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onDuplicateBelow: (
    request: DocumentNodeDuplicateRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onInsertBelow: (request: DocumentNodeInsertRequest) => Promise<DocumentNodeMoveOutcome>
}): JSX.Element {
  const { t } = useI18n()
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(
    () => collectInitiallyExpandedNodeIds(nodes)
  )
  const [draggedNode, setDraggedNode] = useState<DraggedNode | null>(null)
  const [dropHint, setDropHint] = useState<DropHint | null>(null)
  const [movingNodeId, setMovingNodeId] = useState<string | null>(null)
  const [openingLensNodeId, setOpeningLensNodeId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<DocumentNodeContextMenuState | null>(null)
  const [notice, setNotice] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const nodeActionRequestIdRef = useRef(0)
  const hoverPreviewFrameRef = useRef<number | null>(null)
  const pendingHoverRangeRef = useRef<SourceRange | null>(null)
  const dropCommitInProgressRef = useRef(false)
  const dropHintRef = useRef<DropHint | null>(null)
  const contextMenuRef = useRef<HTMLDivElement | null>(null)
  const nodeElementsRef = useRef(new Map<string, HTMLElement>())

  const nodeIdentity = useMemo(() => collectNodeIds(nodes).join('\u0000'), [nodes])
  const nodeEntries = useMemo(() => collectDocumentNodeEntries(nodes), [nodes])
  const selectedEntry = useMemo(
    () => findSelectedDocumentNode(nodeEntries, selectedSourceRange, filePath, sourceRevision),
    [filePath, nodeEntries, selectedSourceRange, sourceRevision]
  )
  const selectedNodeId = selectedEntry?.node.id ?? null
  const selectedAncestorIds = useMemo(
    () => new Set(selectedEntry?.path.slice(0, -1).map((node) => node.id) ?? []),
    [selectedEntry]
  )
  const selectedPathIdentity = selectedEntry?.path.map((node) => node.id).join('\u0000') ?? ''
  const visibleNodeIds = useMemo(
    () => collectVisibleNodeIds(nodes, expandedNodes),
    [expandedNodes, nodes]
  )
  const focusNode = (nodeId: string): void => {
    nodeElementsRef.current.get(nodeId)
      ?.querySelector<HTMLButtonElement>('.documentNodeSelect')
      ?.focus()
  }
  const focusRelativeNode = (nodeId: string, offset: number): void => {
    const currentIndex = visibleNodeIds.indexOf(nodeId)
    if (currentIndex < 0) return
    const nextIndex = Math.max(0, Math.min(visibleNodeIds.length - 1, currentIndex + offset))
    const nextId = visibleNodeIds[nextIndex]
    if (nextId) focusNode(nextId)
  }
  const cancelHoverPreview = (): void => {
    pendingHoverRangeRef.current = null
    if (hoverPreviewFrameRef.current === null) return
    window.cancelAnimationFrame(hoverPreviewFrameRef.current)
    hoverPreviewFrameRef.current = null
  }
  const scheduleHoverPreview = (range: SourceRange): void => {
    pendingHoverRangeRef.current = range
    if (hoverPreviewFrameRef.current !== null) return
    hoverPreviewFrameRef.current = window.requestAnimationFrame(() => {
      hoverPreviewFrameRef.current = null
      const pendingRange = pendingHoverRangeRef.current
      pendingHoverRangeRef.current = null
      if (pendingRange) onPreview(pendingRange)
    })
  }
  useEffect(() => {
    cancelHoverPreview()
    setExpandedNodes(collectInitiallyExpandedNodeIds(nodes))
    setDraggedNode(null)
    setDropHint(null)
    setMovingNodeId(null)
    setOpeningLensNodeId(null)
    setContextMenu(null)
    dropHintRef.current = null
    dropCommitInProgressRef.current = false
    onCancelMovePreview()
  }, [nodeIdentity, nodes, onCancelMovePreview])

  useEffect(() => {
    if (!contextMenu) return
    const closeOnOutsidePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && contextMenuRef.current?.contains(target)) return
      setContextMenu(null)
    }
    const closeOnWindowBlur = (): void => setContextMenu(null)
    window.addEventListener('pointerdown', closeOnOutsidePointerDown, true)
    window.addEventListener('blur', closeOnWindowBlur)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointerDown, true)
      window.removeEventListener('blur', closeOnWindowBlur)
    }
  }, [contextMenu])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(
      () => setNotice(null),
      notice.kind === 'error' ? 4200 : 2200
    )
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (selectedAncestorIds.size === 0) return
    setExpandedNodes((current) => addSetItems(current, selectedAncestorIds))
  }, [selectedAncestorIds])

  useEffect(() => {
    if (!selectedNodeId) return
    const frame = window.requestAnimationFrame(() => {
      const element = nodeElementsRef.current.get(selectedNodeId)
      if (element && typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ block: 'nearest' })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [selectedNodeId, selectedPathIdentity])

  useEffect(() => () => {
    nodeActionRequestIdRef.current += 1
    cancelHoverPreview()
    onPreview(null)
    onCancelMovePreview()
  }, [onCancelMovePreview, onPreview])

  useEffect(() => {
    onPreview(selectedEntry?.node.range ?? null)
  }, [onPreview, selectedEntry])

  const requestMove = async (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position'],
    fromDrag = false
  ): Promise<void> => {
    if (
      movingNodeId ||
      !node.movable ||
      node.id === target.id ||
      (position === 'inside'
        ? target.kind !== 'content' || isListDocumentNode(node)
        : !target.movable || node.moveScope !== target.moveScope)
    ) return
    const requestId = ++nodeActionRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    try {
      const outcome = await onMove({
        filePath,
        sourceRevision,
        range: node.range,
        nodeId: node.id,
        targetId: target.id,
        position
      })
      if (nodeActionRequestIdRef.current !== requestId) return
      setMovingNodeId(null)
      setNotice(createMoveNotice(outcome, t))
    } catch {
      onCancelMovePreview()
      if (nodeActionRequestIdRef.current === requestId) {
        setMovingNodeId(null)
        setNotice({ kind: 'error', message: t('nodes.moveFailed') })
      }
    } finally {
      if (fromDrag) dropCommitInProgressRef.current = false
    }
  }

  const requestInsertBelow = async (node: DocumentNode): Promise<void> => {
    if (movingNodeId || !node.movable) return
    const requestId = ++nodeActionRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    const outcome = await onInsertBelow({ filePath, sourceRevision, range: node.range })
    if (nodeActionRequestIdRef.current !== requestId) return
    setMovingNodeId(null)
    setNotice(createInsertNotice(outcome, t))
  }

  const requestHierarchyChange = async (
    node: DocumentNode,
    direction: DocumentNodeHierarchyRequest['direction']
  ): Promise<void> => {
    if (movingNodeId || !node.movable) return
    const requestId = ++nodeActionRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    try {
      const outcome = await onChangeHierarchy({
        filePath,
        sourceRevision,
        range: node.range,
        nodeId: node.id,
        direction
      })
      if (nodeActionRequestIdRef.current !== requestId) return
      setMovingNodeId(null)
      setNotice(createHierarchyNotice(outcome, direction, t))
    } catch {
      if (nodeActionRequestIdRef.current === requestId) {
        setMovingNodeId(null)
        setNotice({ kind: 'error', message: t('nodes.hierarchyFailed') })
      }
    }
  }

  const requestDuplicateBelow = async (node: DocumentNode): Promise<void> => {
    if (movingNodeId || !node.movable) return
    const requestId = ++nodeActionRequestIdRef.current
    setMovingNodeId(node.id)
    setNotice(null)
    onPreview(null)
    const outcome = await onDuplicateBelow({
      filePath,
      sourceRevision,
      range: node.range,
      nodeId: node.id
    })
    if (nodeActionRequestIdRef.current !== requestId) return
    setMovingNodeId(null)
    setNotice(createDuplicateNotice(outcome, t))
  }

  const copyNodeSource = (node: DocumentNode): void => {
    const nodeSource = readDocumentNodeSource(node, filePath, sourceRevision, source)
    if (nodeSource === null) {
      setNotice({ kind: 'error', message: t('nodes.stale') })
      return
    }
    onCopy(nodeSource)
    setNotice({ kind: 'success', message: t('nodes.copied') })
  }

  const requestOpenInLens = async (node: DocumentNode): Promise<void> => {
    if (openingLensNodeId || movingNodeId) return
    const requestId = ++nodeActionRequestIdRef.current
    setOpeningLensNodeId(node.id)
    setNotice(null)
    const outcome = await onOpenInLens({
      filePath,
      sourceRevision,
      range: node.range
    })
    if (nodeActionRequestIdRef.current !== requestId) return
    setOpeningLensNodeId(null)
    setNotice(createLensNotice(outcome, t))
  }

  return (
    <div
      className="documentNodes"
      onMouseLeave={() => {
        cancelHoverPreview()
        onPreview(selectedEntry?.node.range ?? null)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          cancelHoverPreview()
          onPreview(selectedEntry?.node.range ?? null)
        }
      }}
      onDragEnd={() => {
        setDraggedNode(null)
        setDropHint(null)
        dropHintRef.current = null
        if (!dropCommitInProgressRef.current) onCancelMovePreview()
        onPreview(selectedEntry?.node.range ?? null)
      }}
    >
      <div className="documentNodesScope" title={t('nodes.orderHint')}>
        <IconFileTypeTs size={14} stroke={1.7} aria-hidden="true" />
        <span>{fileBasename(filePath)}</span>
        <small>{t('nodes.sourceOrder')}</small>
      </div>
      {selectedEntry && selectedEntry.path.length > 1 ? (
        <div className="documentNodesSelectionPath">
          <small>{t('nodes.selectionPath')}</small>
          <div>
            {selectedEntry.path.map((node, index) => {
              const name = node.preview || documentNodeKindLabel(node.kind, t)
              const isCurrent = index === selectedEntry.path.length - 1
              return (
                <button
                  type="button"
                  key={node.id}
                  data-node-layer={node.id}
                  data-current={isCurrent ? 'true' : 'false'}
                  aria-current={isCurrent ? 'location' : undefined}
                  title={t('nodes.selectLayer', { name })}
                  onClick={() => onNavigate(node)}
                >
                  {index > 0 ? <IconChevronRight size={11} stroke={1.7} /> : null}
                  <span>{documentNodeKindLabel(node.kind, t)}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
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
          parentNode={null}
          selectedNodeId={selectedNodeId}
          selectedAncestorIds={selectedAncestorIds}
          contextMenuNodeId={contextMenu?.node.id ?? null}
          onToggle={(nodeId) => setExpandedNodes((current) => toggleSetItem(current, nodeId))}
          onFocusNode={focusNode}
          onFocusRelativeNode={focusRelativeNode}
          onNavigate={onNavigate}
          onPreview={scheduleHoverPreview}
          onFocusPreview={onPreview}
          onNodeElement={(nodeId, element) => {
            if (element) nodeElementsRef.current.set(nodeId, element)
            else nodeElementsRef.current.delete(nodeId)
          }}
          onMove={(node, target, position) => void requestMove(node, target, position)}
          onChangeHierarchy={(node, direction) => {
            void requestHierarchyChange(node, direction)
          }}
          onInsertBelow={(node) => void requestInsertBelow(node)}
          onOpenContextMenu={setContextMenu}
          onDragStart={(event, node) => {
            if (!node.movable || movingNodeId) {
              event.preventDefault()
              return
            }
            if (event.dataTransfer) {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', node.id)
            }
            onCancelMovePreview()
            cancelHoverPreview()
            onPreview(node.range)
            dropCommitInProgressRef.current = false
            dropHintRef.current = null
            setDraggedNode({ id: node.id, moveScope: node.moveScope })
            setNotice(null)
          }}
          onDragOver={(event, target) => {
            const sourceNode = findDocumentNode(nodes, draggedNode?.id ?? '')
            const canMoveAsSibling = Boolean(
              sourceNode && target.movable && sourceNode.moveScope === target.moveScope
            )
            const canMoveInside = Boolean(
              sourceNode && target.kind === 'content' && !isListDocumentNode(sourceNode) &&
              !sourceRangesOverlap(sourceNode.range, target.range)
            )
            if (!sourceNode || sourceNode.id === target.id ||
              (!canMoveAsSibling && !canMoveInside)) {
              if (dropHintRef.current) {
                dropHintRef.current = null
                setDropHint(null)
                onCancelMovePreview()
              }
              return
            }
            event.preventDefault()
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
            const bounds = event.currentTarget.getBoundingClientRect()
            const position: DocumentNodeMoveRequest['position'] =
              canMoveInside
                ? 'inside'
                : event.clientY < bounds.top + bounds.height / 2
                  ? 'before'
                  : 'after'
            const nextHint = { targetId: target.id, position }
            if (
              dropHintRef.current?.targetId === nextHint.targetId &&
              dropHintRef.current.position === nextHint.position
            ) {
              if (
                dropHint?.targetId !== nextHint.targetId ||
                dropHint.position !== nextHint.position
              ) setDropHint(nextHint)
              return
            }
            dropHintRef.current = nextHint
            setDropHint(nextHint)
            void onPreviewMove({
              filePath,
              sourceRevision,
              range: sourceNode.range,
              nodeId: sourceNode.id,
              targetId: target.id,
              position
            })
          }}
          onDragLeave={(event, target) => {
            if (
              dropHint?.targetId === target.id &&
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            ) {
              dropHintRef.current = null
              setDropHint(null)
            }
          }}
          onDrop={(event, target) => {
            event.preventDefault()
            const source = findDocumentNode(nodes, draggedNode?.id ?? '')
            const activeDropHint = dropHintRef.current
            const position = activeDropHint?.targetId === target.id
              ? activeDropHint.position
              : null
            dropCommitInProgressRef.current = Boolean(source && position)
            setDraggedNode(null)
            setDropHint(null)
            dropHintRef.current = null
            if (source && position) void requestMove(source, target, position, true)
            else onCancelMovePreview()
          }}
        />
      </div>
      {contextMenu ? (
        <DocumentNodeContextMenu
          menuRef={contextMenuRef}
          state={contextMenu}
          busy={Boolean(movingNodeId || openingLensNodeId)}
          onClose={() => setContextMenu(null)}
          onCopy={copyNodeSource}
          onDuplicateBelow={(node) => void requestDuplicateBelow(node)}
          onNavigate={onNavigate}
          onOpenInLens={(node) => void requestOpenInLens(node)}
          onInsertBelow={(node) => void requestInsertBelow(node)}
          onMove={(node, target, position) => void requestMove(node, target, position)}
          onChangeHierarchy={(node, direction) => {
            void requestHierarchyChange(node, direction)
          }}
        />
      ) : null}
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
  parentNode,
  selectedNodeId,
  selectedAncestorIds,
  contextMenuNodeId,
  onToggle,
  onFocusNode,
  onFocusRelativeNode,
  onNavigate,
  onPreview,
  onFocusPreview,
  onNodeElement,
  onMove,
  onChangeHierarchy,
  onInsertBelow,
  onOpenContextMenu,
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
  parentNode: DocumentNode | null
  selectedNodeId: string | null
  selectedAncestorIds: Set<string>
  contextMenuNodeId: string | null
  onToggle: (nodeId: string) => void
  onFocusNode: (nodeId: string) => void
  onFocusRelativeNode: (nodeId: string, offset: number) => void
  onNavigate: (node: DocumentNode) => void
  onPreview: (range: SourceRange) => void
  onFocusPreview: (range: SourceRange) => void
  onNodeElement: (nodeId: string, element: HTMLElement | null) => void
  onMove: (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ) => void
  onChangeHierarchy: (
    node: DocumentNode,
    direction: DocumentNodeHierarchyRequest['direction']
  ) => void
  onInsertBelow: (node: DocumentNode) => void
  onOpenContextMenu: (state: DocumentNodeContextMenuState) => void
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
        const canIndent = Boolean(
          node.movable && previous?.movable && previous.moveScope === node.moveScope &&
          isListDocumentNode(node) && isListDocumentNode(previous)
        )
        const canOutdent = Boolean(
          node.movable && isListDocumentNode(node) && parentNode && isListDocumentNode(parentNode)
        )
        const NodeIcon = documentNodeIcon(node.kind)
        const nodeName = node.preview || documentNodeKindLabel(node.kind, t)
        const isMoving = movingNodeId === node.id
        const isSelected = selectedNodeId === node.id
        const openContextMenu = (x: number, y: number): void => onOpenContextMenu({
          x,
          y,
          node,
          parentNode,
          previousNode: previous ?? null,
          nextNode: next ?? null
        })
        return (
          <div
            className="documentNodeBranch"
            data-depth={depth}
            key={node.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={isSelected}
            aria-expanded={hasChildren ? isExpanded : undefined}
          >
            <div
              className="documentNodeRow"
              ref={(element) => onNodeElement(node.id, element)}
              data-document-node-id={node.id}
              data-node-kind={node.kind}
              data-selected={isSelected ? 'true' : 'false'}
              data-selection-ancestor={selectedAncestorIds.has(node.id) ? 'true' : 'false'}
              data-dragging={draggedNode?.id === node.id ? 'true' : 'false'}
              data-moving={isMoving ? 'true' : 'false'}
              data-context-open={contextMenuNodeId === node.id ? 'true' : 'false'}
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
              data-drop-inside={
                dropHint?.targetId === node.id && dropHint.position === 'inside'
                  ? 'true'
                  : 'false'
              }
              style={{ '--document-node-depth': depth } as CSSProperties}
              onMouseEnter={() => {
                if (!draggedNode) onPreview(node.range)
              }}
              onFocus={() => onFocusPreview(node.range)}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
                openContextMenu(event.clientX, event.clientY)
              }}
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
                canIndent,
                canOutdent,
                hasChildren,
                isExpanded,
                parentNode,
                onToggle,
                onFocusNode,
                onFocusRelativeNode,
                onNavigate,
                onMove,
                onChangeHierarchy,
                onInsertBelow,
                onOpenContextMenu: (event) => {
                  const bounds = event.currentTarget.getBoundingClientRect()
                  openContextMenu(bounds.left + 24, bounds.top + 24)
                }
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
              <span
                className="documentNodeGrip"
                title={t('nodes.drag')}
                aria-hidden="true"
                draggable={node.movable && !movingNodeId}
                onDragStart={(event) => onDragStart(event, node)}
              >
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
              <button
                className="documentNodeMenuTrigger"
                type="button"
                data-node-menu
                title={t('nodes.moreActions', { name: nodeName })}
                aria-label={t('nodes.moreActions', { name: nodeName })}
                onClick={(event) => {
                  event.stopPropagation()
                  const bounds = event.currentTarget.getBoundingClientRect()
                  openContextMenu(bounds.right, bounds.bottom + 2)
                }}
              >
                <IconDots size={14} stroke={1.8} />
              </button>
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
                  parentNode={node}
                  selectedNodeId={selectedNodeId}
                  selectedAncestorIds={selectedAncestorIds}
                  contextMenuNodeId={contextMenuNodeId}
                  onToggle={onToggle}
                  onFocusNode={onFocusNode}
                  onFocusRelativeNode={onFocusRelativeNode}
                  onNavigate={onNavigate}
                  onPreview={onPreview}
                  onFocusPreview={onFocusPreview}
                  onNodeElement={onNodeElement}
                  onMove={onMove}
                  onChangeHierarchy={onChangeHierarchy}
                  onInsertBelow={onInsertBelow}
                  onOpenContextMenu={onOpenContextMenu}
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
  canIndent,
  canOutdent,
  hasChildren,
  isExpanded,
  parentNode,
  onToggle,
  onFocusNode,
  onFocusRelativeNode,
  onNavigate,
  onMove,
  onChangeHierarchy,
  onInsertBelow,
  onOpenContextMenu
}: {
  event: KeyboardEvent<HTMLElement>
  node: DocumentNode
  previous: DocumentNode | undefined
  next: DocumentNode | undefined
  canMoveUp: boolean
  canMoveDown: boolean
  canIndent: boolean
  canOutdent: boolean
  hasChildren: boolean
  isExpanded: boolean
  parentNode: DocumentNode | null
  onToggle: (nodeId: string) => void
  onFocusNode: (nodeId: string) => void
  onFocusRelativeNode: (nodeId: string, offset: number) => void
  onNavigate: (node: DocumentNode) => void
  onMove: (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ) => void
  onChangeHierarchy: (
    node: DocumentNode,
    direction: DocumentNodeHierarchyRequest['direction']
  ) => void
  onInsertBelow: (node: DocumentNode) => void
  onOpenContextMenu: (event: KeyboardEvent<HTMLElement>) => void
}): void {
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
    event.preventDefault()
    event.stopPropagation()
    onOpenContextMenu(event)
    return
  }
  if (!event.altKey) {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      onFocusRelativeNode(node.id, event.key === 'ArrowUp' ? -1 : 1)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      if (hasChildren && isExpanded) onToggle(node.id)
      else if (parentNode) onFocusNode(parentNode.id)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      event.stopPropagation()
      if (hasChildren && !isExpanded) onToggle(node.id)
      else if (isExpanded && node.children[0]) onFocusNode(node.children[0].id)
      return
    }
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    if (node.movable) onInsertBelow(node)
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    event.stopPropagation()
    if (canOutdent) onChangeHierarchy(node, 'outdent')
    else if (parentNode) onNavigate(parentNode)
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopPropagation()
    if (canIndent) onChangeHierarchy(node, 'indent')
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

function createHierarchyNotice(
  outcome: DocumentNodeMoveOutcome,
  direction: DocumentNodeHierarchyRequest['direction'],
  t: ReturnType<typeof useI18n>['t']
): { kind: 'success' | 'error'; message: string } | null {
  if (outcome.status === 'applied') {
    return {
      kind: 'success',
      message: t(direction === 'indent' ? 'nodes.indented' : 'nodes.outdented')
    }
  }
  if (outcome.status === 'noop') {
    return { kind: 'error', message: t('nodes.hierarchyUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.hierarchyFailed') }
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

function createDuplicateNotice(
  outcome: DocumentNodeMoveOutcome,
  t: ReturnType<typeof useI18n>['t']
): { kind: 'success' | 'error'; message: string } | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.duplicated') }
  }
  if (outcome.status === 'noop') {
    return { kind: 'error', message: t('nodes.duplicateUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.duplicateFailed') }
}

function createLensNotice(
  outcome: DocumentNodeLensOutcome,
  t: ReturnType<typeof useI18n>['t']
): { kind: 'success' | 'error'; message: string } | null {
  if (outcome.status === 'opened') return null
  if (outcome.status === 'unavailable') {
    return { kind: 'error', message: t('nodes.lensUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.lensFailed') }
}
function sourceRangesOverlap(left: SourceRange, right: SourceRange): boolean {
  return left.filePath === right.filePath &&
    left.start.offset < right.end.offset &&
    right.start.offset < left.end.offset
}
