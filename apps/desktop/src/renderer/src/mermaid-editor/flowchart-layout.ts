import type { MermaidFlowchartModel } from './flowchart-model'

export function createMermaidFlowchartNodePositions(
  model: MermaidFlowchartModel
): Record<number, { x: number; y: number }> {
  if (model.nodes.length === 0) return {}
  const outgoing = new Map<number, number[]>()
  for (const edge of model.edges) {
    const targets = outgoing.get(edge.from) ?? []
    targets.push(edge.to)
    outgoing.set(edge.from, targets)
  }

  const depth = new Map<number, number>()
  const visit = (root: number, initialDepth: number): void => {
    depth.set(root, initialDepth)
    const queue = [root]
    while (queue.length > 0) {
      const from = queue.shift()!
      for (const to of outgoing.get(from) ?? []) {
        if (depth.has(to)) continue
        depth.set(to, (depth.get(from) ?? initialDepth) + 1)
        queue.push(to)
      }
    }
  }
  visit(model.nodes[0].id, 0)
  for (const node of model.nodes) {
    if (!depth.has(node.id)) visit(node.id, Math.max(...depth.values()) + 1)
  }

  const rows = new Map<number, number>()
  const maxDepth = Math.max(...depth.values())
  const positions: Record<number, { x: number; y: number }> = {}
  for (const node of model.nodes) {
    const nodeDepth = depth.get(node.id) ?? 0
    const row = rows.get(nodeDepth) ?? 0
    rows.set(nodeDepth, row + 1)
    let x = row * 180
    let y = nodeDepth * 125
    if (model.direction === 'LR' || model.direction === 'RL') {
      x = nodeDepth * 205
      y = row * 105
    }
    if (model.direction === 'BT') y = (maxDepth - nodeDepth) * 125
    if (model.direction === 'RL') x = (maxDepth - nodeDepth) * 205
    positions[node.id] = { x, y }
  }
  return positions
}
