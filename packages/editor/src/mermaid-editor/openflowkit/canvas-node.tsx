import {
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps
} from '@xyflow/react'
import type { JSX } from 'react'

import { normalizeErFields } from './entity-fields'
import type { OpenFlowKitDiagram } from './model'
import type { MermaidDirection, NodeData } from './types'

export interface CanvasNodeData extends NodeData {
  modelNodeId: string
  modelNodeType: string
  direction: MermaidDirection
  pinned: boolean
}

export interface CanvasEdgeData extends Record<string, unknown> {
  modelEdgeId: string
}

export type CanvasNode = Node<CanvasNodeData, 'openflowkit'>
export type CanvasEdge = Edge<CanvasEdgeData>

export const OPENFLOWKIT_NODE_TYPES = { openflowkit: OpenFlowKitNodeView }

const HANDLE_POSITIONS = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left }
] as const

function OpenFlowKitNodeView({ data, selected }: NodeProps<CanvasNode>): JSX.Element {
  return (
    <div
      className="openFlowKitNode"
      data-shape={data.shape ?? 'rectangle'}
      data-kind={data.modelNodeType}
      data-selected={selected ? 'true' : undefined}
      data-pinned={data.pinned ? 'true' : undefined}
    >
      {HANDLE_POSITIONS.map(({ id, position }) => (
        <Handle
          key={id}
          id={id}
          type="source"
          position={position}
          isConnectableStart
          isConnectableEnd
        />
      ))}
      <NodeContent data={data} />
    </div>
  )
}

function NodeContent({ data }: { data: CanvasNodeData }): JSX.Element {
  if (data.modelNodeType === 'class') {
    return (
      <>
        {data.classStereotype ? <small>«{data.classStereotype}»</small> : null}
        <strong>{data.label || data.modelNodeId}</strong>
        {data.classAttributes?.length ? (
          <ul>{data.classAttributes.slice(0, 4).map((entry) => <li key={entry}>{entry}</li>)}</ul>
        ) : null}
        {data.classMethods?.length ? (
          <ul>{data.classMethods.slice(0, 3).map((entry) => <li key={entry}>{entry}</li>)}</ul>
        ) : null}
      </>
    )
  }
  if (data.modelNodeType === 'er_entity') {
    const fields = normalizeErFields(data.erFields)
    return (
      <>
        <strong>{data.label || data.modelNodeId}</strong>
        {fields.length ? (
          <ul>{fields.slice(0, 5).map((field, index) => (
            <li key={`${field.name}-${index}`}>
              {field.isPrimaryKey ? 'PK ' : field.isForeignKey ? 'FK ' : ''}
              {field.name || 'field'} <span>{field.dataType}</span>
            </li>
          ))}</ul>
        ) : null}
      </>
    )
  }
  if (data.modelNodeType === 'journey') {
    return (
      <>
        <small>{data.journeySection || 'General'}</small>
        <strong>{data.journeyTask || data.label || data.modelNodeId}</strong>
        <span>{data.journeyActor || ''}{typeof data.journeyScore === 'number'
          ? ` · ${data.journeyScore}/5`
          : ''}</span>
      </>
    )
  }
  if (data.modelNodeType === 'architecture') {
    return (
      <>
        <small>{data.archResourceType || 'service'} · {data.archProvider || 'server'}</small>
        <strong>{data.label || data.modelNodeId}</strong>
      </>
    )
  }
  if (data.modelNodeType === 'sequence_participant') {
    return (
      <>
        <small>{data.seqParticipantKind || 'participant'}</small>
        <strong>{data.label || data.modelNodeId}</strong>
      </>
    )
  }
  if (data.modelNodeType === 'sequence_note') {
    return (
      <>
        <small>note · {data.seqNotePosition || 'over'}</small>
        <strong>{data.label || data.modelNodeId}</strong>
      </>
    )
  }
  if (data.modelNodeType === 'mindmap') {
    return (
      <>
        <small>{data.mindmapDepth === 0 ? 'root' : 'branch'}</small>
        <strong>{data.label || data.modelNodeId}</strong>
      </>
    )
  }
  return (
    <>
      <small>{data.modelNodeType.replaceAll('_', ' ')}</small>
      <strong>{data.label || data.modelNodeId}</strong>
    </>
  )
}

export function createCanvasNodes(
  diagram: OpenFlowKitDiagram,
  pinnedNodeIds: ReadonlySet<string>
): CanvasNode[] {
  return diagram.nodes.map((node) => ({
    ...node,
    type: 'openflowkit',
    draggable: !pinnedNodeIds.has(node.id),
    data: {
      ...node.data,
      modelNodeId: node.id,
      modelNodeType: node.type ?? 'node',
      direction: diagram.direction ?? 'TB',
      pinned: pinnedNodeIds.has(node.id)
    }
  }))
}

export function reconcileCanvasNodes(
  current: CanvasNode[],
  diagram: OpenFlowKitDiagram,
  pinnedNodeIds: ReadonlySet<string>
): CanvasNode[] {
  const currentById = new Map(current.map((node) => [node.data.modelNodeId, node]))
  return createCanvasNodes(diagram, pinnedNodeIds).map((node) => {
    const existing = currentById.get(node.data.modelNodeId)
    return {
      ...node,
      position: existing?.position ?? node.position,
      selected: existing?.selected,
      zIndex: existing?.zIndex
    }
  })
}

export function createCanvasEdges(diagram: OpenFlowKitDiagram): CanvasEdge[] {
  return diagram.edges.map((edge) => ({
    ...edge,
    data: { ...edge.data, modelEdgeId: edge.id },
    type: edge.type ?? 'smoothstep'
  }))
}
