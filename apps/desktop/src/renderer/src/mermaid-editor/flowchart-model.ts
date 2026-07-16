export type MermaidFlowchartDirection = 'TD' | 'LR' | 'BT' | 'RL'
export type MermaidFlowchartNodeShape = 'rectangle' | 'rounded' | 'diamond' | 'circle'

export interface MermaidFlowchartNode {
  id: number
  label: string
  shape: MermaidFlowchartNodeShape
}

export interface MermaidFlowchartEdge {
  id: number
  from: number
  to: number
  label: string
}

export interface MermaidFlowchartModel {
  direction: MermaidFlowchartDirection
  nodes: MermaidFlowchartNode[]
  edges: MermaidFlowchartEdge[]
}

export function createDefaultMermaidFlowchart(): MermaidFlowchartModel {
  return {
    direction: 'TD',
    nodes: [
      { id: 1, label: 'Start', shape: 'rounded' },
      { id: 2, label: 'Finish', shape: 'rectangle' }
    ],
    edges: [{ id: 1, from: 1, to: 2, label: '' }]
  }
}

export function createDecisionMermaidFlowchart(): MermaidFlowchartModel {
  return {
    direction: 'TD',
    nodes: [
      { id: 1, label: 'Start', shape: 'rounded' },
      { id: 2, label: 'Decision', shape: 'diamond' },
      { id: 3, label: 'Done', shape: 'rectangle' }
    ],
    edges: [
      { id: 1, from: 1, to: 2, label: '' },
      { id: 2, from: 2, to: 3, label: 'Yes' },
      { id: 3, from: 2, to: 1, label: 'No' }
    ]
  }
}

export function serializeMermaidFlowchart(model: MermaidFlowchartModel): string {
  const lines = [`flowchart ${model.direction}`]
  for (const node of model.nodes) {
    lines.push(`  N${node.id}${serializeNodeLabel(node.label, node.shape)}`)
  }
  const nodeIds = new Set(model.nodes.map((node) => node.id))
  for (const edge of model.edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue
    const label = edge.label.trim()
    const connector = label ? ` -->|${escapeMermaidText(label)}| ` : ' --> '
    lines.push(`  N${edge.from}${connector}N${edge.to}`)
  }
  return lines.join('\n')
}

export function appendMermaidFlowchartNode(
  model: MermaidFlowchartModel
): MermaidFlowchartModel {
  const id = Math.max(0, ...model.nodes.map((node) => node.id)) + 1
  return {
    ...model,
    nodes: [...model.nodes, { id, label: `Node ${id}`, shape: 'rectangle' }]
  }
}

export function removeMermaidFlowchartNode(
  model: MermaidFlowchartModel,
  nodeId: number
): MermaidFlowchartModel {
  if (model.nodes.length <= 1) return model
  return {
    ...model,
    nodes: model.nodes.filter((node) => node.id !== nodeId),
    edges: model.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId)
  }
}

export function appendMermaidFlowchartEdge(
  model: MermaidFlowchartModel
): MermaidFlowchartModel {
  if (model.nodes.length < 2) return model
  return connectMermaidFlowchartNodes(
    model,
    model.nodes[0].id,
    model.nodes[1].id
  )
}

export function connectMermaidFlowchartNodes(
  model: MermaidFlowchartModel,
  from: number,
  to: number
): MermaidFlowchartModel {
  const nodeIds = new Set(model.nodes.map((node) => node.id))
  if (!nodeIds.has(from) || !nodeIds.has(to)) return model
  const id = Math.max(0, ...model.edges.map((edge) => edge.id)) + 1
  return {
    ...model,
    edges: [
      ...model.edges,
      { id, from, to, label: '' }
    ]
  }
}

export function removeMermaidFlowchartEdge(
  model: MermaidFlowchartModel,
  edgeId: number
): MermaidFlowchartModel {
  return {
    ...model,
    edges: model.edges.filter((edge) => edge.id !== edgeId)
  }
}

function serializeNodeLabel(label: string, shape: MermaidFlowchartNodeShape): string {
  const value = `"${escapeMermaidText(label)}"`
  if (shape === 'rounded') return `(${value})`
  if (shape === 'diamond') return `{${value}}`
  if (shape === 'circle') return `((${value}))`
  return `[${value}]`
}

function escapeMermaidText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('|', '&#124;')
    .replaceAll('\r\n', '<br/>')
    .replaceAll('\r', '<br/>')
    .replaceAll('\n', '<br/>')
}
