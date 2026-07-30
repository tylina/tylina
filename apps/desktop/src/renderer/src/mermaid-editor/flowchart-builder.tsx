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
import { useEffect, useRef, useState, type JSX } from 'react'

import { useI18n } from '../app/locale'
import { createMermaidFlowchartNodePositions } from './flowchart-layout'
import {
  appendMermaidFlowchartEdge,
  appendMermaidFlowchartNode,
  connectMermaidFlowchartNodes,
  removeMermaidFlowchartEdge,
  removeMermaidFlowchartNode,
  type MermaidFlowchartDirection,
  type MermaidFlowchartModel,
  type MermaidFlowchartNodeShape
} from './flowchart-model'

const DIRECTIONS: MermaidFlowchartDirection[] = ['TD', 'LR', 'BT', 'RL']
const NODE_SHAPES: MermaidFlowchartNodeShape[] = [
  'rectangle',
  'rounded',
  'diamond',
  'circle'
]

interface MermaidCanvasNodeData extends Record<string, unknown> {
  nodeId: number
  label: string
  shape: MermaidFlowchartNodeShape
  direction: MermaidFlowchartDirection
}

interface MermaidCanvasEdgeData extends Record<string, unknown> {
  edgeId: number
}

type MermaidCanvasNode = Node<MermaidCanvasNodeData, 'mermaid'>
type MermaidCanvasEdge = Edge<MermaidCanvasEdgeData>

const NODE_TYPES = { mermaid: MermaidFlowchartNodeView }

export function MermaidFlowchartBuilder({
  model,
  disabled,
  onChange
}: {
  model: MermaidFlowchartModel
  disabled: boolean
  onChange(model: MermaidFlowchartModel): void
}): JSX.Element {
  const { t } = useI18n()
  const initialPositions = createMermaidFlowchartNodePositions(model)
  const [nodes, setNodes, onNodesChange] = useNodesState<MermaidCanvasNode>(
    createCanvasNodes(model, initialPositions)
  )
  const [edges, setEdges, onEdgesChange] = useEdgesState<MermaidCanvasEdge>(
    createCanvasEdges(model)
  )
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<number | null>(null)
  const flowRef = useRef<ReactFlowInstance<MermaidCanvasNode, MermaidCanvasEdge> | null>(null)

  useEffect(() => {
    setNodes((current) => reconcileCanvasNodes(current, model))
    setEdges(createCanvasEdges(model))
    if (!model.nodes.some((node) => node.id === selectedNodeId)) setSelectedNodeId(null)
    if (!model.edges.some((edge) => edge.id === selectedEdgeId)) setSelectedEdgeId(null)
  }, [model, selectedEdgeId, selectedNodeId, setEdges, setNodes])

  const selectedNode = model.nodes.find((node) => node.id === selectedNodeId) ?? null
  const selectedEdge = model.edges.find((edge) => edge.id === selectedEdgeId) ?? null

  const applyAutoLayout = (nextModel: MermaidFlowchartModel = model): void => {
    const positions = createMermaidFlowchartNodePositions(nextModel)
    setNodes(createCanvasNodes(nextModel, positions))
    window.requestAnimationFrame(() => flowRef.current?.fitView({ padding: 0.22, maxZoom: 1.15 }))
  }

  const applyConnection = (connection: Connection): void => {
    const from = canvasNodeId(connection.source)
    const to = canvasNodeId(connection.target)
    if (from === null || to === null) return
    onChange(connectMermaidFlowchartNodes(model, from, to))
  }

  return (
    <div className="mermaidFlowchartBuilder">
      <div className="mermaidFlowchartToolbar">
        <label>
          <span>{t('mermaidEditor.direction')}</span>
          <select
            value={model.direction}
            disabled={disabled}
            onChange={(event) => {
              const nextModel = {
                ...model,
                direction: event.currentTarget.value as MermaidFlowchartDirection
              }
              onChange(nextModel)
              applyAutoLayout(nextModel)
            }}
          >
            {DIRECTIONS.map((direction) => (
              <option key={direction} value={direction}>
                {t(`mermaidEditor.direction.${direction}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="mermaidFlowchartToolbarActions">
          <button
            type="button"
            disabled={disabled}
            onClick={() => applyAutoLayout()}
          >
            <IconLayout size={14} />
            {t('mermaidEditor.autoLayout')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const nextModel = appendMermaidFlowchartNode(model)
              setSelectedNodeId(nextModel.nodes.at(-1)?.id ?? null)
              setSelectedEdgeId(null)
              onChange(nextModel)
            }}
          >
            <IconPlus size={14} />
            {t('mermaidEditor.addNode')}
          </button>
        </div>
      </div>

      <div className="mermaidFlowchartCanvas" data-testid="mermaid-flowchart-canvas">
        <ReactFlow<MermaidCanvasNode, MermaidCanvasEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          nodesDraggable={!disabled}
          nodesConnectable={!disabled}
          elementsSelectable={!disabled}
          deleteKeyCode={disabled ? null : ['Backspace', 'Delete']}
          fitView
          fitViewOptions={{ padding: 0.22, maxZoom: 1.15 }}
          minZoom={0.35}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={{ type: 'smoothstep' }}
          onInit={(instance) => { flowRef.current = instance }}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={applyConnection}
          onNodesDelete={(deletedNodes) => {
            let nextModel = model
            for (const node of deletedNodes) {
              nextModel = removeMermaidFlowchartNode(nextModel, node.data.nodeId)
            }
            onChange(nextModel)
          }}
          onEdgesDelete={(deletedEdges) => {
            let nextModel = model
            for (const edge of deletedEdges) {
              nextModel = removeMermaidFlowchartEdge(nextModel, edge.data?.edgeId ?? -1)
            }
            onChange(nextModel)
          }}
          onSelectionChange={({ nodes: selectedNodes, edges: selectedEdges }) => {
            const nodeId = selectedNodes[0]?.data.nodeId
            const edgeId = selectedEdges[0]?.data?.edgeId
            if (nodeId !== undefined) {
              setSelectedNodeId(nodeId)
              setSelectedEdgeId(null)
            } else if (edgeId !== undefined) {
              setSelectedNodeId(null)
              setSelectedEdgeId(edgeId)
            }
          }}
          onPaneClick={() => {
            setSelectedNodeId(null)
            setSelectedEdgeId(null)
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
          <MiniMap pannable zoomable style={{ width: 120, height: 80 }} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      <section className="mermaidFlowchartInspector" aria-label={t('mermaidEditor.inspector')}>
        {selectedNode ? (
          <>
            <strong>N{selectedNode.id}</strong>
            <input
              className="nodrag"
              aria-label={t('mermaidEditor.nodeLabel', { node: selectedNode.id })}
              value={selectedNode.label}
              disabled={disabled}
              onChange={(event) => onChange({
                ...model,
                nodes: model.nodes.map((node) => node.id === selectedNode.id
                  ? { ...node, label: event.currentTarget.value }
                  : node)
              })}
            />
            <select
              aria-label={t('mermaidEditor.nodeShape', { node: selectedNode.id })}
              value={selectedNode.shape}
              disabled={disabled}
              onChange={(event) => onChange({
                ...model,
                nodes: model.nodes.map((node) => node.id === selectedNode.id
                  ? { ...node, shape: event.currentTarget.value as MermaidFlowchartNodeShape }
                  : node)
              })}
            >
              {NODE_SHAPES.map((shape) => (
                <option key={shape} value={shape}>{t(`mermaidEditor.shape.${shape}`)}</option>
              ))}
            </select>
            <button
              className="isDelete"
              type="button"
              aria-label={t('mermaidEditor.removeNode', { node: selectedNode.id })}
              disabled={disabled || model.nodes.length <= 1}
              onClick={() => onChange(removeMermaidFlowchartNode(model, selectedNode.id))}
            >
              <IconTrash size={14} />
            </button>
          </>
        ) : selectedEdge ? (
          <>
            <strong>{t('mermaidEditor.connection', { connection: selectedEdge.id })}</strong>
            <select
              aria-label={t('mermaidEditor.connectionFrom', { connection: selectedEdge.id })}
              value={selectedEdge.from}
              disabled={disabled}
              onChange={(event) => onChange(updateEdge(model, selectedEdge.id, {
                from: Number(event.currentTarget.value)
              }))}
            >
              {model.nodes.map((node) => (
                <option key={node.id} value={node.id}>N{node.id} · {node.label}</option>
              ))}
            </select>
            <select
              aria-label={t('mermaidEditor.connectionTo', { connection: selectedEdge.id })}
              value={selectedEdge.to}
              disabled={disabled}
              onChange={(event) => onChange(updateEdge(model, selectedEdge.id, {
                to: Number(event.currentTarget.value)
              }))}
            >
              {model.nodes.map((node) => (
                <option key={node.id} value={node.id}>N{node.id} · {node.label}</option>
              ))}
            </select>
            <input
              aria-label={t('mermaidEditor.connectionLabel', { connection: selectedEdge.id })}
              placeholder={t('mermaidEditor.connectionLabelPlaceholder')}
              value={selectedEdge.label}
              disabled={disabled}
              onChange={(event) => onChange(updateEdge(model, selectedEdge.id, {
                label: event.currentTarget.value
              }))}
            />
            <button
              className="isDelete"
              type="button"
              aria-label={t('mermaidEditor.removeConnection', { connection: selectedEdge.id })}
              disabled={disabled}
              onClick={() => onChange(removeMermaidFlowchartEdge(model, selectedEdge.id))}
            >
              <IconTrash size={14} />
            </button>
          </>
        ) : (
          <>
            <span>{t('mermaidEditor.canvasHint')}</span>
            <button
              type="button"
              disabled={disabled || model.nodes.length < 2}
              onClick={() => onChange(appendMermaidFlowchartEdge(model))}
            >
              <IconPlus size={14} />
              {t('mermaidEditor.addConnection')}
            </button>
          </>
        )}
      </section>
    </div>
  )
}

function MermaidFlowchartNodeView({ data, selected }: NodeProps<MermaidCanvasNode>): JSX.Element {
  const horizontal = data.direction === 'LR' || data.direction === 'RL'
  const targetPosition = horizontal
    ? data.direction === 'LR' ? Position.Left : Position.Right
    : data.direction === 'TD' ? Position.Top : Position.Bottom
  const sourcePosition = horizontal
    ? data.direction === 'LR' ? Position.Right : Position.Left
    : data.direction === 'TD' ? Position.Bottom : Position.Top
  return (
    <div
      className="mermaidFlowchartCanvasNode"
      data-shape={data.shape}
      data-selected={selected ? 'true' : undefined}
    >
      <Handle type="target" position={targetPosition} />
      <span>{data.label || `N${data.nodeId}`}</span>
      <Handle type="source" position={sourcePosition} />
    </div>
  )
}

function createCanvasNodes(
  model: MermaidFlowchartModel,
  positions: Record<number, { x: number; y: number }>
): MermaidCanvasNode[] {
  return model.nodes.map((node) => ({
    id: `N${node.id}`,
    type: 'mermaid',
    position: positions[node.id] ?? { x: 0, y: 0 },
    data: { ...node, nodeId: node.id, direction: model.direction }
  }))
}

function reconcileCanvasNodes(
  current: MermaidCanvasNode[],
  model: MermaidFlowchartModel
): MermaidCanvasNode[] {
  const defaultPositions = createMermaidFlowchartNodePositions(model)
  return model.nodes.map((node) => {
    const existing = current.find((candidate) => candidate.data.nodeId === node.id)
    return {
      id: `N${node.id}`,
      type: 'mermaid',
      position: existing?.position ?? defaultPositions[node.id] ?? { x: 0, y: 0 },
      selected: existing?.selected,
      data: { ...node, nodeId: node.id, direction: model.direction }
    }
  })
}

function createCanvasEdges(model: MermaidFlowchartModel): MermaidCanvasEdge[] {
  return model.edges.map((edge) => ({
    id: `E${edge.id}`,
    source: `N${edge.from}`,
    target: `N${edge.to}`,
    label: edge.label || undefined,
    data: { edgeId: edge.id },
    type: 'smoothstep'
  }))
}

function canvasNodeId(value: string | null): number | null {
  if (!value?.startsWith('N')) return null
  const id = Number(value.slice(1))
  return Number.isInteger(id) ? id : null
}

function updateEdge(
  model: MermaidFlowchartModel,
  edgeId: number,
  patch: Partial<Pick<MermaidFlowchartModel['edges'][number], 'from' | 'to' | 'label'>>
): MermaidFlowchartModel {
  return {
    ...model,
    edges: model.edges.map((edge) => edge.id === edgeId ? { ...edge, ...patch } : edge)
  }
}
