import type { ElkNode } from 'elkjs/lib/elk-api'

import type { OpenFlowKitDiagram } from './model'
import type { FlowNode, MermaidDirection } from './types'

export interface OpenFlowKitPosition {
  x: number
  y: number
}

function elkDirection(direction: MermaidDirection | undefined): string {
  if (direction === 'LR') return 'RIGHT'
  if (direction === 'RL') return 'LEFT'
  if (direction === 'BT') return 'UP'
  return 'DOWN'
}

function nodeSize(node: FlowNode): { width: number; height: number } {
  const explicitWidth = Number(node.data.width ?? node.style?.width)
  const explicitHeight = Number(node.data.height ?? node.style?.height)
  if (Number.isFinite(explicitWidth) && Number.isFinite(explicitHeight)) {
    return { width: explicitWidth, height: explicitHeight }
  }
  if (node.type === 'class' || node.type === 'er_entity') return { width: 230, height: 140 }
  if (node.type === 'section' || node.type === 'group') return { width: 320, height: 220 }
  if (node.type === 'sequence_participant') return { width: 160, height: 72 }
  return { width: 180, height: 76 }
}

export function buildOpenFlowKitElkGraph(diagram: OpenFlowKitDiagram): ElkNode {
  const nodeIds = new Set(diagram.nodes.map((node) => node.id))
  const childrenByParent = new Map<string, FlowNode[]>()
  const roots: FlowNode[] = []
  for (const node of diagram.nodes) {
    if (node.parentId && nodeIds.has(node.parentId)) {
      childrenByParent.set(node.parentId, [...(childrenByParent.get(node.parentId) ?? []), node])
    } else {
      roots.push(node)
    }
  }

  const toElkNode = (node: FlowNode): ElkNode => {
    const children = childrenByParent.get(node.id)
    return {
      id: node.id,
      ...nodeSize(node),
      ...(children && children.length > 0
        ? {
            children: children.map(toElkNode),
            layoutOptions: {
              'elk.algorithm': 'layered',
              'elk.direction': elkDirection(diagram.direction),
              'elk.padding': '[top=34,left=24,bottom=24,right=24]'
            }
          }
        : {})
    }
  }

  return {
    id: 'root',
    children: roots.map(toElkNode),
    edges: diagram.edges
      .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
      .map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target] })),
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': elkDirection(diagram.direction),
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '52',
      'elk.layered.spacing.nodeNodeBetweenLayers': '72',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]'
    }
  }
}

export function collectOpenFlowKitElkPositions(graph: ElkNode): Record<string, OpenFlowKitPosition> {
  const positions: Record<string, OpenFlowKitPosition> = {}
  const visit = (node: ElkNode, parentX: number, parentY: number): void => {
    const x = parentX + (node.x ?? 0)
    const y = parentY + (node.y ?? 0)
    if (node.id !== 'root') positions[node.id] = { x, y }
    for (const child of node.children ?? []) visit(child, x, y)
  }
  visit(graph, 0, 0)
  return positions
}

export function fallbackOpenFlowKitPositions(
  diagram: OpenFlowKitDiagram
): Record<string, OpenFlowKitPosition> {
  const horizontal = diagram.direction === 'LR' || diagram.direction === 'RL'
  const reverse = diagram.direction === 'RL' || diagram.direction === 'BT'
  const ordered = reverse ? [...diagram.nodes].reverse() : diagram.nodes
  return Object.fromEntries(ordered.map((node, index) => [
    node.id,
    horizontal
      ? { x: index * 250, y: 0 }
      : { x: 0, y: index * 148 }
  ]))
}
