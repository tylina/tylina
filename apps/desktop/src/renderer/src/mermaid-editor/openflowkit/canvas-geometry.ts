import type { CanvasNode } from './canvas-node'

export type OpenFlowKitAlignment =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'

function nodeWidth(node: CanvasNode): number {
  return node.measured?.width ?? node.width ?? 150
}

function nodeHeight(node: CanvasNode): number {
  return node.measured?.height ?? node.height ?? 60
}

export function alignOpenFlowKitNodes(
  nodes: CanvasNode[],
  selectedIds: ReadonlySet<string>,
  alignment: OpenFlowKitAlignment
): CanvasNode[] {
  const selected = nodes.filter((node) => selectedIds.has(node.data.modelNodeId))
  if (selected.length < 2) return nodes
  const left = Math.min(...selected.map((node) => node.position.x))
  const right = Math.max(...selected.map((node) => node.position.x + nodeWidth(node)))
  const top = Math.min(...selected.map((node) => node.position.y))
  const bottom = Math.max(...selected.map((node) => node.position.y + nodeHeight(node)))
  const centerX = (left + right) / 2
  const centerY = (top + bottom) / 2
  return nodes.map((node) => {
    if (!selectedIds.has(node.data.modelNodeId)) return node
    const position = { ...node.position }
    if (alignment === 'left') position.x = left
    if (alignment === 'center') position.x = centerX - nodeWidth(node) / 2
    if (alignment === 'right') position.x = right - nodeWidth(node)
    if (alignment === 'top') position.y = top
    if (alignment === 'middle') position.y = centerY - nodeHeight(node) / 2
    if (alignment === 'bottom') position.y = bottom - nodeHeight(node)
    return { ...node, position }
  })
}

export function distributeOpenFlowKitNodes(
  nodes: CanvasNode[],
  selectedIds: ReadonlySet<string>,
  direction: 'horizontal' | 'vertical'
): CanvasNode[] {
  const selected = nodes
    .filter((node) => selectedIds.has(node.data.modelNodeId))
    .sort((left, right) => direction === 'horizontal'
      ? left.position.x - right.position.x
      : left.position.y - right.position.y)
  if (selected.length < 3) return nodes
  const first = selected[0]
  const last = selected.at(-1)!
  const start = direction === 'horizontal' ? first.position.x : first.position.y
  const end = direction === 'horizontal' ? last.position.x : last.position.y
  const step = (end - start) / (selected.length - 1)
  const positionById = new Map(selected.map((node, index) => [
    node.data.modelNodeId,
    start + step * index
  ]))
  return nodes.map((node) => {
    const positionValue = positionById.get(node.data.modelNodeId)
    if (positionValue === undefined) return node
    return {
      ...node,
      position: direction === 'horizontal'
        ? { ...node.position, x: positionValue }
        : { ...node.position, y: positionValue }
    }
  })
}
