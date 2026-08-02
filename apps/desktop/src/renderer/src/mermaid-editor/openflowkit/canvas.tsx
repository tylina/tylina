import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import IconLayout from '@tabler/icons-react/dist/esm/icons/IconLayout.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'

import { useI18n } from '../../app/locale'
import { layoutOpenFlowKitDiagram } from './layout'
import {
  appendOpenFlowKitNode,
  connectOpenFlowKitNodes,
  removeOpenFlowKitEdge,
  removeOpenFlowKitNode,
  updateOpenFlowKitDirection,
  updateOpenFlowKitEdgeLabel,
  updateOpenFlowKitNodeLabel,
  updateOpenFlowKitNodeShape,
  type OpenFlowKitDiagram
} from './model'
import type { MermaidDirection, NodeData } from './types'

interface CanvasNodeData extends NodeData {
  modelNodeId: string
  modelNodeType: string
  direction: MermaidDirection
}

interface CanvasEdgeData extends Record<string, unknown> {
  modelEdgeId: string
}

type CanvasNode = Node<CanvasNodeData, 'openflowkit'>
type CanvasEdge = Edge<CanvasEdgeData>

const NODE_TYPES = { openflowkit: OpenFlowKitNodeView }
const DIRECTIONS: MermaidDirection[] = ['TB', 'LR', 'BT', 'RL']
const SHAPES: NonNullable<NodeData['shape']>[] = [
  'rectangle', 'rounded', 'capsule', 'diamond', 'hexagon',
  'cylinder', 'ellipse', 'parallelogram', 'circle'
]

export function OpenFlowKitCanvas({
  diagram,
  disabled,
  onChange
}: {
  diagram: OpenFlowKitDiagram
  disabled: boolean
  onChange(diagram: OpenFlowKitDiagram): void
}): JSX.Element {
  const { t } = useI18n()
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(
    createCanvasNodes(diagram)
  )
  const [edges, setEdges, onEdgesChange] = useEdgesState<CanvasEdge>(
    createCanvasEdges(diagram)
  )
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const flowRef = useRef<ReactFlowInstance<CanvasNode, CanvasEdge> | null>(null)
  const topologyKey = useMemo(() => [
    diagram.diagramType,
    diagram.direction,
    diagram.nodes.map((node) => `${node.id}:${node.parentId ?? ''}`).join(','),
    diagram.edges.map((edge) => `${edge.source}>${edge.target}`).join(',')
  ].join('|'), [diagram.diagramType, diagram.direction, diagram.edges, diagram.nodes])

  useEffect(() => {
    setNodes((current) => reconcileCanvasNodes(current, diagram))
    setEdges(createCanvasEdges(diagram))
    setSelectedNodeId((current) => current && diagram.nodes.some((node) => node.id === current)
      ? current
      : null)
    setSelectedEdgeId((current) => current && diagram.edges.some((edge) => edge.id === current)
      ? current
      : null)
  }, [diagram, setEdges, setNodes])

  const applyAutoLayout = useCallback((): void => {
    void layoutOpenFlowKitDiagram(diagram).then((positions) => {
      setNodes((current) => current.map((node) => ({
        ...node,
        position: positions[node.data.modelNodeId] ?? node.position
      })))
      window.requestAnimationFrame(() => {
        void flowRef.current?.fitView({ padding: 0.2, maxZoom: 1.15, duration: 180 })
      })
    }).catch(() => {
      window.requestAnimationFrame(() => {
        void flowRef.current?.fitView({ padding: 0.2, maxZoom: 1.15 })
      })
    })
  }, [diagram, setNodes])

  useEffect(() => {
    if (diagram.nodes.length === 0) return
    applyAutoLayout()
  // Layout follows structural changes, while label/source keystrokes preserve the current canvas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topologyKey])

  const selectedNode = diagram.nodes.find((node) => node.id === selectedNodeId) ?? null
  const selectedEdge = diagram.edges.find((edge) => edge.id === selectedEdgeId) ?? null
  const connectionsEnabled = diagram.diagramType !== 'journey'
  const edgeLabelsEnabled = diagram.diagramType !== 'architecture' &&
    diagram.diagramType !== 'mindmap'

  const applyConnection = (connection: Connection): void => {
    if (!connection.source || !connection.target) return
    onChange(connectOpenFlowKitNodes(diagram, connection.source, connection.target))
  }

  return (
    <div className="openFlowKitBuilder" data-diagram-type={diagram.diagramType ?? undefined}>
      <div className="openFlowKitToolbar">
        <div className="openFlowKitFamily">
          <strong>{diagram.diagramType}</strong>
          <span>{t('mermaidEditor.familySummary', {
            nodes: diagram.nodes.length,
            edges: diagram.edges.length
          })}</span>
        </div>
        {(diagram.diagramType === 'flowchart' || diagram.diagramType === 'stateDiagram') && (
          <label>
            <span>{t('mermaidEditor.direction')}</span>
            <select
              value={diagram.direction ?? 'TB'}
              disabled={disabled}
              onChange={(event) => onChange(updateOpenFlowKitDirection(
                diagram,
                event.currentTarget.value as MermaidDirection
              ))}
            >
              {DIRECTIONS.map((direction) => (
                <option key={direction} value={direction}>
                  {t(`mermaidEditor.direction.${direction === 'TB' ? 'TD' : direction}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="openFlowKitToolbarActions">
          <button type="button" disabled={disabled} onClick={applyAutoLayout}>
            <IconLayout size={14} />
            {t('mermaidEditor.autoLayout')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const next = appendOpenFlowKitNode(diagram)
              const addedNodeId = next.nodes.at(-1)?.id ?? null
              setNodes((current) => reconcileCanvasNodes(current, next).map((node) => ({
                ...node,
                selected: node.data.modelNodeId === addedNodeId
              })))
              setSelectedNodeId(addedNodeId)
              setSelectedEdgeId(null)
              onChange(next)
            }}
          >
            <IconPlus size={14} />
            {t('mermaidEditor.addNode')}
          </button>
        </div>
      </div>

      <div className="openFlowKitCanvas" data-testid="openflowkit-mermaid-canvas">
        <ReactFlow<CanvasNode, CanvasEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          nodesDraggable={!disabled}
          nodesConnectable={!disabled && connectionsEnabled}
          elementsSelectable={!disabled}
          deleteKeyCode={disabled ? null : ['Backspace', 'Delete']}
          fitView
          fitViewOptions={{ padding: 0.2, maxZoom: 1.15 }}
          minZoom={0.25}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={{ type: 'smoothstep' }}
          onInit={(instance) => { flowRef.current = instance }}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={applyConnection}
          onNodesDelete={(deletedNodes) => {
            let next = diagram
            for (const node of deletedNodes) {
              next = removeOpenFlowKitNode(next, node.data.modelNodeId)
            }
            onChange(next)
          }}
          onEdgesDelete={(deletedEdges) => {
            let next = diagram
            for (const edge of deletedEdges) {
              next = removeOpenFlowKitEdge(next, edge.data?.modelEdgeId ?? edge.id)
            }
            onChange(next)
          }}
          onSelectionChange={({ nodes: selectedNodes, edges: selectedEdges }) => {
            const nodeId = selectedNodes[0]?.data.modelNodeId
            const edgeId = selectedEdges[0]?.data?.modelEdgeId
            setSelectedNodeId(nodeId ?? null)
            setSelectedEdgeId(nodeId ? null : (edgeId ?? null))
          }}
          onPaneClick={() => {
            setSelectedNodeId(null)
            setSelectedEdgeId(null)
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
          <MiniMap pannable zoomable style={{ width: 116, height: 76 }} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      <section className="openFlowKitInspector" aria-label={t('mermaidEditor.inspector')}>
        {selectedNode ? (
          <>
            <strong>{selectedNode.id}</strong>
            <input
              className="nodrag"
              aria-label={t('mermaidEditor.nodeLabel', { node: selectedNode.id })}
              value={String(selectedNode.data.label ?? '')}
              disabled={disabled}
              onChange={(event) => onChange(updateOpenFlowKitNodeLabel(
                diagram,
                selectedNode.id,
                event.currentTarget.value
              ))}
            />
            {diagram.diagramType === 'flowchart' && (
              <select
                aria-label={t('mermaidEditor.nodeShape', { node: selectedNode.id })}
                value={selectedNode.data.shape ?? 'rectangle'}
                disabled={disabled}
                onChange={(event) => onChange(updateOpenFlowKitNodeShape(
                  diagram,
                  selectedNode.id,
                  event.currentTarget.value as NonNullable<NodeData['shape']>
                ))}
              >
                {SHAPES.map((shape) => (
                  <option key={shape} value={shape}>{t(`mermaidEditor.shape.${shape}`)}</option>
                ))}
              </select>
            )}
            <button
              className="isDelete"
              type="button"
              aria-label={t('mermaidEditor.removeNode', { node: selectedNode.id })}
              disabled={disabled || diagram.nodes.length <= 1}
              onClick={() => onChange(removeOpenFlowKitNode(diagram, selectedNode.id))}
            >
              <IconTrash size={14} />
            </button>
          </>
        ) : selectedEdge ? (
          <>
            <strong>{selectedEdge.source} → {selectedEdge.target}</strong>
            {edgeLabelsEnabled ? (
              <input
                aria-label={t('mermaidEditor.connectionLabel', { connection: selectedEdge.id })}
                placeholder={t('mermaidEditor.connectionLabelPlaceholder')}
                value={typeof selectedEdge.label === 'string' ? selectedEdge.label : ''}
                disabled={disabled}
                onChange={(event) => onChange(updateOpenFlowKitEdgeLabel(
                  diagram,
                  selectedEdge.id,
                  event.currentTarget.value
                ))}
              />
            ) : <span>{t('mermaidEditor.connectionLabelUnavailable')}</span>}
            <button
              className="isDelete"
              type="button"
              aria-label={t('mermaidEditor.removeConnection', { connection: selectedEdge.id })}
              disabled={disabled}
              onClick={() => onChange(removeOpenFlowKitEdge(diagram, selectedEdge.id))}
            >
              <IconTrash size={14} />
            </button>
          </>
        ) : (
          <span>{connectionsEnabled
            ? t('mermaidEditor.canvasHint')
            : t('mermaidEditor.journeyCanvasHint')}</span>
        )}
      </section>
    </div>
  )
}

function OpenFlowKitNodeView({ data, selected }: NodeProps<CanvasNode>): JSX.Element {
  const horizontal = data.direction === 'LR' || data.direction === 'RL'
  const targetPosition = horizontal
    ? data.direction === 'LR' ? Position.Left : Position.Right
    : data.direction === 'TB' ? Position.Top : Position.Bottom
  const sourcePosition = horizontal
    ? data.direction === 'LR' ? Position.Right : Position.Left
    : data.direction === 'TB' ? Position.Bottom : Position.Top
  return (
    <div
      className="openFlowKitNode"
      data-shape={data.shape ?? 'rectangle'}
      data-kind={data.modelNodeType}
      data-selected={selected ? 'true' : undefined}
    >
      <Handle type="target" position={targetPosition} />
      <small>{data.modelNodeType.replaceAll('_', ' ')}</small>
      <span>{data.label || data.modelNodeId}</span>
      <Handle type="source" position={sourcePosition} />
    </div>
  )
}

function createCanvasNodes(diagram: OpenFlowKitDiagram): CanvasNode[] {
  return diagram.nodes.map((node) => ({
    ...node,
    type: 'openflowkit',
    data: {
      ...node.data,
      modelNodeId: node.id,
      modelNodeType: node.type ?? 'node',
      direction: diagram.direction ?? 'TB'
    }
  }))
}

function reconcileCanvasNodes(
  current: CanvasNode[],
  diagram: OpenFlowKitDiagram
): CanvasNode[] {
  const currentById = new Map(current.map((node) => [node.data.modelNodeId, node]))
  return createCanvasNodes(diagram).map((node) => {
    const existing = currentById.get(node.data.modelNodeId)
    return {
      ...node,
      position: existing?.position ?? node.position,
      selected: existing?.selected
    }
  })
}

function createCanvasEdges(diagram: OpenFlowKitDiagram): CanvasEdge[] {
  return diagram.edges.map((edge) => ({
    ...edge,
    data: { ...edge.data, modelEdgeId: edge.id },
    type: edge.type ?? 'smoothstep'
  }))
}
