import type { Node } from '@xyflow/react'

import { OPENFLOWKIT_ARROW_CLOSED, type FlowEdge } from './types'

export const SECTION_MIN_WIDTH = 300
export const SECTION_MIN_HEIGHT = 180

function createFallbackUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (token) => {
    const randomNibble = Math.floor(Math.random() * 16)
    const value = token === 'x' ? randomNibble : (randomNibble & 0x3) | 0x8
    return value.toString(16)
  })
}

export function createId(prefix?: string): string {
  const randomUUID = globalThis.crypto?.randomUUID
  const id = typeof randomUUID === 'function'
    ? randomUUID.call(globalThis.crypto)
    : createFallbackUuid()
  return prefix ? `${prefix}-${id}` : id
}

export function createDefaultEdge(
  source: string,
  target: string,
  label?: string,
  id?: string
): FlowEdge {
  return {
    id: id ?? createId(`e-${source}-${target}`),
    source,
    target,
    label,
    type: 'smoothstep',
    markerEnd: { type: OPENFLOWKIT_ARROW_CLOSED },
    style: { stroke: '#94a3b8', strokeWidth: 2 },
    data: {}
  }
}

type NodeWithParent = Node & { parentId?: string; extent?: Node['extent'] }

export function getNodeParentId(node: NodeWithParent): string {
  return typeof node.parentId === 'string' ? node.parentId : ''
}

export function setNodeParent<T extends Node>(
  node: T,
  parentId: string,
  options: { constrainToParent?: boolean } = {}
): T {
  const next = { ...node, parentId } as NodeWithParent
  if (options.constrainToParent) next.extent = 'parent'
  else delete next.extent
  return next as T
}
