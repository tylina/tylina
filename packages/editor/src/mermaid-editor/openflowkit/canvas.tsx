import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  SelectionMode,
  useEdgesState,
  useNodesState,
  type Connection,
  type ReactFlowInstance,
  type Viewport
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent
} from 'react'

import {
  alignOpenFlowKitNodes,
  distributeOpenFlowKitNodes,
  type OpenFlowKitAlignment
} from './canvas-geometry'
import { OpenFlowKitInspector } from './canvas-inspector'
import {
  createCanvasEdges,
  createCanvasNodes,
  OPENFLOWKIT_NODE_TYPES,
  reconcileCanvasNodes,
  type CanvasEdge,
  type CanvasNode
} from './canvas-node'
import {
  OpenFlowKitCanvasHeader,
  OpenFlowKitFloatingToolbar,
  OpenFlowKitNavigationControls
} from './canvas-toolbar'
import {
  OpenFlowKitContextMenu,
  type OpenFlowKitContextMenuState,
  type OpenFlowKitMenuAction
} from './context-menu'
import { layoutOpenFlowKitDiagram } from './layout'
import {
  appendOpenFlowKitNode,
  appendOpenFlowKitConnectedNode,
  connectOpenFlowKitNodes,
  copyOpenFlowKitSelection,
  duplicateOpenFlowKitSelection,
  pasteOpenFlowKitSelection,
  removeOpenFlowKitSelection,
  renameOpenFlowKitNode,
  reverseOpenFlowKitEdge,
  updateOpenFlowKitDirection,
  updateOpenFlowKitEdge,
  updateOpenFlowKitNode,
  wrapOpenFlowKitSelectionInSection,
  type OpenFlowKitClipboard,
  type OpenFlowKitDiagram
} from './model'
import type { EdgeData, MermaidDirection, NodeData } from './types'

const HISTORY_LIMIT = 100

export function OpenFlowKitCanvas({
  diagram,
  disabled,
  onChange
}: {
  diagram: OpenFlowKitDiagram
  disabled: boolean
  onChange(diagram: OpenFlowKitDiagram): void
}): JSX.Element {
  const [pinnedNodeIds, setPinnedNodeIds] = useState<Set<string>>(() => new Set())
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(
    createCanvasNodes(diagram, pinnedNodeIds)
  )
  const [edges, setEdges, onEdgesChange] = useEdgesState<CanvasEdge>(
    createCanvasEdges(diagram)
  )
  const [mode, setMode] = useState<'select' | 'pan'>('select')
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 })
  const [menu, setMenu] = useState<OpenFlowKitContextMenuState | null>(null)
  const [clipboard, setClipboard] = useState<OpenFlowKitClipboard | null>(null)
  const [focusVersion, setFocusVersion] = useState(0)
  const [history, setHistory] = useState<{
    past: OpenFlowKitDiagram[]
    future: OpenFlowKitDiagram[]
  }>({ past: [], future: [] })
  const flowRef = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const currentDiagramRef = useRef(diagram)
  const expectedSourceRef = useRef(diagram.source)
  const pinnedRef = useRef(pinnedNodeIds)
  pinnedRef.current = pinnedNodeIds

  const topologyKey = useMemo(() => [
    diagram.diagramType,
    diagram.direction,
    diagram.nodes.map((node) => `${node.id}:${node.parentId ?? ''}`).join(','),
    diagram.edges.map((edge) => `${edge.source}>${edge.target}`).join(',')
  ].join('|'), [diagram.diagramType, diagram.direction, diagram.edges, diagram.nodes])
  const selectedNodeIds = useMemo(() => nodes
    .filter((node) => node.selected)
    .map((node) => node.data.modelNodeId), [nodes])
  const selectedEdgeIds = useMemo(() => edges
    .filter((edge) => edge.selected)
    .map((edge) => edge.data?.modelEdgeId ?? edge.id), [edges])
  const selectedNodeIdSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds])

  useEffect(() => {
    if (diagram.source !== expectedSourceRef.current) {
      setHistory({ past: [], future: [] })
    }
    expectedSourceRef.current = diagram.source
    currentDiagramRef.current = diagram
    setNodes((current) => reconcileCanvasNodes(current, diagram, pinnedRef.current))
    setEdges((current) => reconcileCanvasEdges(current, diagram))
    setPinnedNodeIds((current) => new Set([...current].filter((nodeId) => (
      diagram.nodes.some((node) => node.id === nodeId)
    ))))
  }, [diagram, setEdges, setNodes])

  const publishWithoutHistory = useCallback((next: OpenFlowKitDiagram): void => {
    expectedSourceRef.current = next.source
    currentDiagramRef.current = next
    onChange(next)
  }, [onChange])

  const commit = useCallback((next: OpenFlowKitDiagram): void => {
    const current = currentDiagramRef.current
    if (next.source === current.source) return
    setHistory((value) => ({
      past: [...value.past, current].slice(-HISTORY_LIMIT),
      future: []
    }))
    publishWithoutHistory(next)
  }, [publishWithoutHistory])

  const applyAutoLayout = useCallback((): void => {
    void layoutOpenFlowKitDiagram(currentDiagramRef.current).then((positions) => {
      setNodes((current) => current.map((node) => ({
        ...node,
        position: pinnedRef.current.has(node.data.modelNodeId)
          ? node.position
          : positions[node.data.modelNodeId] ?? node.position
      })))
      window.requestAnimationFrame(() => {
        void flowRef.current?.fitView({ padding: 0.18, maxZoom: 1.2, duration: 220 })
      })
    }).catch(() => {
      window.requestAnimationFrame(() => {
        void flowRef.current?.fitView({ padding: 0.18, maxZoom: 1.2 })
      })
    })
  }, [setNodes])

  useEffect(() => {
    if (diagram.nodes.length === 0) return
    applyAutoLayout()
  // Structural changes are laid out; label edits keep the user's working geometry.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topologyKey])

  const selectOnly = useCallback((nodeIds: readonly string[], edgeIds: readonly string[] = []): void => {
    const nextNodeIds = new Set(nodeIds)
    const nextEdgeIds = new Set(edgeIds)
    setNodes((current) => current.map((node) => ({
      ...node,
      selected: nextNodeIds.has(node.data.modelNodeId)
    })))
    setEdges((current) => current.map((edge) => ({
      ...edge,
      selected: nextEdgeIds.has(edge.data?.modelEdgeId ?? edge.id)
    })))
  }, [setEdges, setNodes])

  const selectNewNodes = useCallback((before: OpenFlowKitDiagram, after: OpenFlowKitDiagram): void => {
    const beforeIds = new Set(before.nodes.map((node) => node.id))
    const addedIds = after.nodes.filter((node) => !beforeIds.has(node.id)).map((node) => node.id)
    setNodes(reconcileCanvasNodes(nodes, after, pinnedRef.current).map((node) => ({
      ...node,
      selected: addedIds.includes(node.data.modelNodeId)
    })))
    setEdges(createCanvasEdges(after).map((edge) => ({ ...edge, selected: false })))
  }, [nodes, setEdges, setNodes])

  const addNode = useCallback((clientPosition?: { x: number; y: number }): void => {
    if (disabled) return
    const current = currentDiagramRef.current
    const instance = flowRef.current
    const position = instance
      ? instance.screenToFlowPosition(clientPosition ?? canvasCenter(rootRef.current))
      : undefined
    const next = current.diagramType === 'mindmap' && selectedNodeIds.length === 1
      ? appendOpenFlowKitConnectedNode(current, selectedNodeIds[0])
      : appendOpenFlowKitNode(current, position)
    selectNewNodes(current, next)
    commit(next)
  }, [commit, disabled, selectNewNodes, selectedNodeIds])

  const addConnectedNode = useCallback((): void => {
    if (disabled || selectedNodeIds.length !== 1) return
    const current = currentDiagramRef.current
    const next = appendOpenFlowKitConnectedNode(current, selectedNodeIds[0])
    selectNewNodes(current, next)
    commit(next)
  }, [commit, disabled, selectNewNodes, selectedNodeIds])

  const copySelection = useCallback((): void => {
    const copied = copyOpenFlowKitSelection(currentDiagramRef.current, selectedNodeIds)
    if (copied) setClipboard(copied)
  }, [selectedNodeIds])

  const duplicateSelection = useCallback((): void => {
    if (disabled || selectedNodeIds.length === 0) return
    const current = currentDiagramRef.current
    const next = duplicateOpenFlowKitSelection(current, selectedNodeIds)
    selectNewNodes(current, next)
    commit(next)
  }, [commit, disabled, selectNewNodes, selectedNodeIds])

  const pasteSelection = useCallback((): void => {
    if (disabled || !clipboard) return
    const current = currentDiagramRef.current
    const next = pasteOpenFlowKitSelection(current, clipboard)
    selectNewNodes(current, next)
    commit(next)
  }, [clipboard, commit, disabled, selectNewNodes])

  const deleteSelection = useCallback((): void => {
    if (disabled || (selectedNodeIds.length === 0 && selectedEdgeIds.length === 0)) return
    const next = removeOpenFlowKitSelection(
      currentDiagramRef.current,
      selectedNodeIds,
      selectedEdgeIds
    )
    commit(next)
    selectOnly([])
  }, [commit, disabled, selectOnly, selectedEdgeIds, selectedNodeIds])

  const undo = useCallback((): void => {
    const previous = history.past.at(-1)
    if (!previous) return
    const current = currentDiagramRef.current
    setHistory({ past: history.past.slice(0, -1), future: [current, ...history.future] })
    publishWithoutHistory(previous)
  }, [history, publishWithoutHistory])

  const redo = useCallback((): void => {
    const next = history.future[0]
    if (!next) return
    const current = currentDiagramRef.current
    setHistory({ past: [...history.past, current], future: history.future.slice(1) })
    publishWithoutHistory(next)
  }, [history, publishWithoutHistory])

  const align = useCallback((alignment: OpenFlowKitAlignment): void => {
    setNodes((current) => alignOpenFlowKitNodes(current, selectedNodeIdSet, alignment))
  }, [selectedNodeIdSet, setNodes])

  const distribute = useCallback((direction: 'horizontal' | 'vertical'): void => {
    setNodes((current) => distributeOpenFlowKitNodes(current, selectedNodeIdSet, direction))
  }, [selectedNodeIdSet, setNodes])

  const togglePinned = useCallback((nodeId: string, pinned: boolean): void => {
    setPinnedNodeIds((current) => {
      const next = new Set(current)
      if (pinned) next.add(nodeId)
      else next.delete(nodeId)
      return next
    })
    setNodes((current) => current.map((node) => node.data.modelNodeId === nodeId
      ? { ...node, draggable: !pinned, data: { ...node.data, pinned } }
      : node))
  }, [setNodes])

  const moveSelectionInStack = useCallback((placement: 'front' | 'back'): void => {
    if (selectedNodeIds.length === 0) return
    setNodes((current) => {
      const zIndexes = current.map((node) => node.zIndex ?? 0)
      const zIndex = placement === 'front'
        ? Math.max(0, ...zIndexes) + 1
        : Math.min(0, ...zIndexes) - 1
      return current.map((node) => selectedNodeIdSet.has(node.data.modelNodeId)
        ? { ...node, zIndex }
        : node)
    })
  }, [selectedNodeIdSet, selectedNodeIds.length, setNodes])

  const groupSelection = useCallback((): void => {
    if (disabled || selectedNodeIds.length === 0) return
    const current = currentDiagramRef.current
    const next = wrapOpenFlowKitSelectionInSection(current, selectedNodeIds)
    selectNewNodes(current, next)
    commit(next)
  }, [commit, disabled, selectNewNodes, selectedNodeIds])

  const renameNode = useCallback((nodeId: string, requestedId: string): void => {
    const current = currentDiagramRef.current
    const next = renameOpenFlowKitNode(current, nodeId, requestedId)
    if (next === current) return
    const currentIds = new Set(current.nodes.map((node) => node.id))
    const nextId = next.nodes.find((node) => !currentIds.has(node.id))?.id
    commit(next)
    if (nextId) selectOnly([nextId])
  }, [commit, selectOnly])

  const handleMenuAction = useCallback((action: OpenFlowKitMenuAction): void => {
    if (action === 'add') addNode({ x: menu?.x ?? 0, y: menu?.y ?? 0 })
    if (action === 'add-connected') addConnectedNode()
    if (action === 'arrange') applyAutoLayout()
    if (action === 'copy') copySelection()
    if (action === 'paste') pasteSelection()
    if (action === 'duplicate') duplicateSelection()
    if (action === 'delete') deleteSelection()
    if (action === 'edit') setFocusVersion((value) => value + 1)
    if (action === 'reverse' && selectedEdgeIds[0]) {
      commit(reverseOpenFlowKitEdge(currentDiagramRef.current, selectedEdgeIds[0]))
    }
    if ((action === 'pin' || action === 'unpin') && selectedNodeIds[0]) {
      togglePinned(selectedNodeIds[0], action === 'pin')
    }
    if (action === 'front' || action === 'back') moveSelectionInStack(action)
    if (action === 'group') groupSelection()
    if (action.startsWith('align-')) align(action.slice('align-'.length) as OpenFlowKitAlignment)
    if (action === 'distribute-horizontal') distribute('horizontal')
    if (action === 'distribute-vertical') distribute('vertical')
  }, [addConnectedNode, addNode, align, applyAutoLayout, commit, copySelection,
    deleteSelection, distribute, duplicateSelection, groupSelection, menu, moveSelectionInStack,
    pasteSelection, selectedEdgeIds, selectedNodeIds, togglePinned])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || isEditableTarget(event.target)) return
    const command = event.metaKey || event.ctrlKey
    if (command && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      selectOnly(currentDiagramRef.current.nodes.map((node) => node.id))
      return
    }
    if (command && event.key.toLowerCase() === 'c' && selectedNodeIds.length > 0) {
      event.preventDefault()
      copySelection()
      return
    }
    if (command && event.key.toLowerCase() === 'v' && clipboard) {
      event.preventDefault()
      pasteSelection()
      return
    }
    if (command && event.key.toLowerCase() === 'd' && selectedNodeIds.length > 0) {
      event.preventDefault()
      duplicateSelection()
      return
    }
    if (command && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
      return
    }
    if (command && event.key.toLowerCase() === 'y') {
      event.preventDefault()
      redo()
      return
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault()
      deleteSelection()
      return
    }
    if (event.key === 'Enter' && (selectedNodeIds.length === 1 || selectedEdgeIds.length === 1)) {
      event.preventDefault()
      setFocusVersion((value) => value + 1)
      return
    }
    if (event.key === 'Escape') {
      setMenu(null)
      selectOnly([])
    }
  }

  if (!diagram.diagramType) return <div />
  const connectionsEnabled = diagram.diagramType !== 'journey'
  const hasSelection = selectedNodeIds.length > 0 || selectedEdgeIds.length > 0

  return (
    <div
      ref={rootRef}
      className="openFlowKitBuilder"
      data-diagram-type={diagram.diagramType}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => {
        if (!isEditableTarget(event.target)) event.currentTarget.focus({ preventScroll: true })
      }}
    >
      <OpenFlowKitCanvasHeader
        diagramType={diagram.diagramType}
        direction={diagram.direction ?? 'TB'}
        nodeCount={diagram.nodes.length}
        edgeCount={diagram.edges.length}
        disabled={disabled}
        onDirectionChange={(direction: MermaidDirection) => commit(
          updateOpenFlowKitDirection(currentDiagramRef.current, direction)
        )}
      />
      <div className="openFlowKitStudio">
        <div className="openFlowKitCanvas" data-testid="openflowkit-mermaid-canvas">
          <ReactFlow<CanvasNode, CanvasEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={OPENFLOWKIT_NODE_TYPES}
            nodesDraggable={!disabled}
            nodesConnectable={!disabled && connectionsEnabled}
            elementsSelectable={!disabled}
            connectionMode={ConnectionMode.Loose}
            deleteKeyCode={null}
            panOnDrag={mode === 'pan'}
            selectionOnDrag={mode === 'select'}
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode="Shift"
            fitView
            fitViewOptions={{ padding: 0.18, maxZoom: 1.2 }}
            minZoom={0.2}
            maxZoom={3}
            snapToGrid
            snapGrid={[16, 16]}
            proOptions={{ hideAttribution: true }}
            defaultEdgeOptions={{ type: 'smoothstep' }}
            onInit={(instance) => { flowRef.current = instance }}
            onMove={(_, nextViewport) => setViewport(nextViewport)}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={(connection: Connection) => {
              if (!connection.source || !connection.target) return
              commit(connectOpenFlowKitNodes(
                currentDiagramRef.current,
                connection.source,
                connection.target
              ))
            }}
            onPaneClick={(event) => {
              if (event.detail === 2 && mode === 'select') {
                addNode({ x: event.clientX, y: event.clientY })
                return
              }
              setMenu(null)
              selectOnly([])
            }}
            onPaneContextMenu={(event) => {
              event.preventDefault()
              setMenu({ type: 'pane', x: event.clientX, y: event.clientY })
            }}
            onNodeDoubleClick={(_, node) => {
              selectOnly([node.data.modelNodeId])
              setFocusVersion((value) => value + 1)
            }}
            onNodeContextMenu={(event, node) => {
              event.preventDefault()
              const selectedIds = node.selected && selectedNodeIds.length > 1
                ? selectedNodeIds
                : [node.data.modelNodeId]
              selectOnly(selectedIds)
              setMenu({
                type: selectedIds.length > 1 ? 'multi' : 'node',
                x: event.clientX,
                y: event.clientY,
                nodeId: node.data.modelNodeId,
                selectedCount: selectedIds.length
              })
            }}
            onEdgeDoubleClick={(_, edge) => {
              selectOnly([], [edge.data?.modelEdgeId ?? edge.id])
              setFocusVersion((value) => value + 1)
            }}
            onEdgeContextMenu={(event, edge) => {
              event.preventDefault()
              const edgeId = edge.data?.modelEdgeId ?? edge.id
              selectOnly([], [edgeId])
              setMenu({ type: 'edge', x: event.clientX, y: event.clientY, edgeId })
            }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <MiniMap pannable zoomable position="top-right" />
            <OpenFlowKitFloatingToolbar
              mode={mode}
              disabled={disabled}
              hasSelection={hasSelection}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              onModeChange={setMode}
              onAdd={() => addNode()}
              onLayout={applyAutoLayout}
              onUndo={undo}
              onRedo={redo}
              onDelete={deleteSelection}
            />
            <OpenFlowKitNavigationControls
              zoom={viewport.zoom}
              onZoomIn={() => { void flowRef.current?.zoomIn({ duration: 180 }) }}
              onZoomOut={() => { void flowRef.current?.zoomOut({ duration: 180 }) }}
              onFit={() => { void flowRef.current?.fitView({ padding: 0.18, duration: 240 }) }}
            />
          </ReactFlow>
        </div>
        <OpenFlowKitInspector
          diagram={diagram}
          selectedNodeIds={selectedNodeIds}
          selectedEdgeId={selectedEdgeIds.length === 1 ? selectedEdgeIds[0] : null}
          disabled={disabled}
          focusVersion={focusVersion}
          onSelectNode={(nodeId) => selectOnly([nodeId])}
          onNodeChange={(nodeId, updates: Partial<NodeData>) => commit(
            updateOpenFlowKitNode(currentDiagramRef.current, nodeId, updates)
          )}
          onNodeRename={renameNode}
          onEdgeChange={(edgeId, updates: {
            source?: string
            target?: string
            label?: string
            data?: Partial<EdgeData>
          }) => commit(updateOpenFlowKitEdge(currentDiagramRef.current, edgeId, updates))}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
          onAlign={align}
          onDistribute={distribute}
        />
      </div>
      {menu ? (
        <OpenFlowKitContextMenu
          state={menu}
          canPaste={Boolean(clipboard && clipboard.diagramType === diagram.diagramType)}
          canAddConnected={connectionsEnabled}
          canGroup={diagram.diagramType === 'flowchart' && selectedNodeIds.length > 0}
          pinned={Boolean(menu.nodeId && pinnedNodeIds.has(menu.nodeId))}
          onAction={handleMenuAction}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  )
}

function reconcileCanvasEdges(
  current: CanvasEdge[],
  diagram: OpenFlowKitDiagram
): CanvasEdge[] {
  const currentById = new Map(current.map((edge) => [edge.data?.modelEdgeId ?? edge.id, edge]))
  return createCanvasEdges(diagram).map((edge) => ({
    ...edge,
    selected: currentById.get(edge.data?.modelEdgeId ?? edge.id)?.selected
  }))
}

function canvasCenter(element: HTMLElement | null): { x: number; y: number } {
  const bounds = element?.querySelector('.openFlowKitCanvas')?.getBoundingClientRect()
  if (!bounds) return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
  return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
}
