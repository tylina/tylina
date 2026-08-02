import { parseMermaidWithOpenFlowKit } from './parser'
import { toMermaid } from './serializer'
import {
  OPENFLOWKIT_ARROW_CLOSED,
  type DiagramType,
  type FlowEdge,
  type FlowNode,
  type MermaidDirection
} from './types'

export type OpenFlowKitImportState =
  | 'editable_full'
  | 'editable_partial'
  | 'invalid_source'
  | 'unsupported_family'
  | 'unsupported_construct'

export interface OpenFlowKitDiagram {
  source: string
  originalSource: string
  diagramType: DiagramType | null
  nodes: FlowNode[]
  edges: FlowEdge[]
  direction?: MermaidDirection
  diagnostics: string[]
  importState: OpenFlowKitImportState
  dirty: boolean
}

function importStateForParse({
  rawType,
  diagramType,
  error,
  diagnostics
}: {
  rawType: string | null
  diagramType: DiagramType | null
  error?: string
  diagnostics?: string[]
}): OpenFlowKitImportState {
  if (!rawType) return 'invalid_source'
  if (!diagramType) return 'unsupported_family'
  if (error) return 'unsupported_construct'
  return diagnostics && diagnostics.length > 0 ? 'editable_partial' : 'editable_full'
}

export function parseOpenFlowKitMermaid(source: string): OpenFlowKitDiagram {
  const parsed = parseMermaidWithOpenFlowKit(source)
  const diagnostics = [
    ...(parsed.diagnostics ?? []),
    ...sourcePreservationDiagnostics(source),
    ...architectureCompatibilityDiagnostics(parsed)
  ]
  return {
    source,
    originalSource: source,
    diagramType: parsed.diagramType,
    nodes: parsed.nodes,
    edges: parsed.edges,
    direction: parsed.direction,
    diagnostics: parsed.error
      ? [parsed.error, ...diagnostics]
      : diagnostics,
    importState: importStateForParse({ ...parsed, diagnostics }),
    dirty: false
  }
}

function architectureCompatibilityDiagnostics(
  parsed: ReturnType<typeof parseMermaidWithOpenFlowKit>
): string[] {
  if (parsed.diagramType !== 'architecture') return []
  const hasExtendedNode = parsed.nodes.some((node) => {
    const kind = node.data.archResourceType
    return typeof kind === 'string' && !['service', 'group', 'junction'].includes(kind)
  })
  const hasLabeledEdge = parsed.edges.some((edge) => Boolean(edge.label))
  return [
    ...(hasExtendedNode
      ? ['Extended OpenFlowKit architecture node kinds require conversion to Mermaid services.']
      : []),
    ...(hasLabeledEdge
      ? ['Architecture edge labels require conversion because standard Mermaid does not support them.']
      : [])
  ]
}

function sourcePreservationDiagnostics(source: string): string[] {
  const diagnostics: string[] = []
  for (const rawLine of source.replaceAll('\r\n', '\n').split('\n')) {
    const line = rawLine.trim()
    if (line.startsWith('%%')) {
      diagnostics.push('Mermaid comments and directives require conversion before visual editing.')
      break
    }
  }
  if (source.replaceAll('\r\n', '\n').split('\n').some((rawLine) => {
    const line = rawLine.trim().toLowerCase()
    return line.startsWith('click ') || line.startsWith('acctitle') || line.startsWith('accdescr')
  })) {
    diagnostics.push('Mermaid links or accessibility directives require conversion before visual editing.')
  }
  return diagnostics
}

export function serializeOpenFlowKitMermaid(model: OpenFlowKitDiagram): string {
  if (!model.dirty) return model.source
  return toMermaid(model.nodes, model.edges, model.direction)
}

function withSerializedSource(
  model: OpenFlowKitDiagram,
  nodes: FlowNode[],
  edges: FlowEdge[] = model.edges
): OpenFlowKitDiagram {
  const dirty = { ...model, nodes, edges, dirty: true }
  return { ...dirty, source: serializeOpenFlowKitMermaid(dirty) }
}

function canMutate(model: OpenFlowKitDiagram): boolean {
  return model.importState === 'editable_full' && model.diagramType !== null
}

function uniqueNodeId(model: OpenFlowKitDiagram): string {
  const prefix = model.diagramType === 'classDiagram'
    ? 'Class'
    : model.diagramType === 'erDiagram'
      ? 'ENTITY'
      : model.diagramType === 'sequence'
        ? 'Participant'
        : 'Node'
  const occupied = new Set(model.nodes.map((node) => node.id))
  let number = model.nodes.length + 1
  while (occupied.has(`${prefix}${number}`)) number += 1
  return `${prefix}${number}`
}

function nativeNode(
  diagramType: DiagramType,
  id: string,
  position: { x: number; y: number }
): FlowNode {
  const base = { id, position, data: { label: id } }
  switch (diagramType) {
    case 'stateDiagram':
      return { ...base, type: 'state' }
    case 'classDiagram':
      return {
        ...base,
        type: 'class',
        data: { ...base.data, classAttributes: [], classMethods: [] }
      }
    case 'erDiagram':
      return { ...base, type: 'er_entity', data: { ...base.data, erFields: [] } }
    case 'mindmap':
      return { ...base, type: 'mindmap', data: { ...base.data, mindmapDepth: 0 } }
    case 'journey':
      return {
        ...base,
        type: 'journey',
        data: {
          ...base.data,
          journeyTitle: modelSafeTitle(id),
          journeySection: 'General',
          journeyTask: id,
          journeyScore: 3
        }
      }
    case 'architecture':
      return {
        ...base,
        type: 'architecture',
        data: { ...base.data, archResourceType: 'service', archProvider: 'server' }
      }
    case 'sequence':
      return {
        ...base,
        type: 'sequence_participant',
        data: { ...base.data, seqParticipantKind: 'participant' }
      }
    case 'flowchart':
      return { ...base, type: 'process', data: { ...base.data, shape: 'rounded' } }
  }
}

function modelSafeTitle(fallback: string): string {
  return fallback === 'Node1' ? 'Journey' : fallback
}

export function appendOpenFlowKitNode(model: OpenFlowKitDiagram): OpenFlowKitDiagram {
  if (!canMutate(model) || !model.diagramType) return model
  const id = uniqueNodeId(model)
  const last = model.nodes.at(-1)
  const position = {
    x: (last?.position.x ?? -220) + 220,
    y: last?.position.y ?? 0
  }
  return withSerializedSource(model, [
    ...model.nodes,
    nativeNode(model.diagramType, id, position)
  ])
}

function edgeDataForType(
  diagramType: DiagramType,
  order: number
): NonNullable<FlowEdge['data']> {
  if (diagramType === 'classDiagram') return { classRelation: '-->' }
  if (diagramType === 'erDiagram') return { erRelation: '||--||' }
  if (diagramType === 'architecture') return { archDirection: '-->' }
  if (diagramType === 'sequence') {
    return { seqMessageKind: 'sync', seqMessageOrder: order }
  }
  return {}
}

export function connectOpenFlowKitNodes(
  model: OpenFlowKitDiagram,
  source: string,
  target: string
): OpenFlowKitDiagram {
  if (!canMutate(model) || !model.diagramType || source === target) return model
  const nodeIds = new Set(model.nodes.map((node) => node.id))
  if (!nodeIds.has(source) || !nodeIds.has(target)) return model
  if (model.diagramType === 'journey') return model
  const id = `edge-${source}-${target}-${model.edges.length + 1}`
  const edge: FlowEdge = {
    id,
    source,
    target,
    type: 'smoothstep',
    markerEnd: { type: OPENFLOWKIT_ARROW_CLOSED },
    data: edgeDataForType(model.diagramType, model.edges.length + 1)
  }
  let nodes = model.nodes
  if (model.diagramType === 'mindmap') {
    const sourceDepth = model.nodes.find((node) => node.id === source)?.data.mindmapDepth
    nodes = model.nodes.map((node) => node.id === target
      ? {
          ...node,
          data: {
            ...node.data,
            mindmapParentId: source,
            mindmapDepth: typeof sourceDepth === 'number' ? sourceDepth + 1 : 1
          }
        }
      : node)
  }
  return withSerializedSource(model, nodes, [...model.edges, edge])
}

export function removeOpenFlowKitNode(
  model: OpenFlowKitDiagram,
  nodeId: string
): OpenFlowKitDiagram {
  if (!canMutate(model) || model.nodes.length <= 1) return model
  const nodes = model.nodes.filter((node) => node.id !== nodeId)
  if (nodes.length === model.nodes.length) return model
  const edges = model.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId)
  return withSerializedSource(model, nodes, edges)
}

export function removeOpenFlowKitEdge(
  model: OpenFlowKitDiagram,
  edgeId: string
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const edges = model.edges.filter((edge) => edge.id !== edgeId)
  return edges.length === model.edges.length ? model : withSerializedSource(model, model.nodes, edges)
}

export function updateOpenFlowKitEdgeLabel(
  model: OpenFlowKitDiagram,
  edgeId: string,
  label: string
): OpenFlowKitDiagram {
  if (!canMutate(model) || model.diagramType === 'architecture' || model.diagramType === 'mindmap') {
    return model
  }
  const edges = model.edges.map((edge) => edge.id === edgeId
    ? {
        ...edge,
        label,
        data: {
          ...edge.data,
          ...(model.diagramType === 'classDiagram' ? { classRelationLabel: label } : {}),
          ...(model.diagramType === 'erDiagram' ? { erRelationLabel: label } : {})
        }
      }
    : edge)
  return withSerializedSource(model, model.nodes, edges)
}

export function updateOpenFlowKitDirection(
  model: OpenFlowKitDiagram,
  direction: MermaidDirection
): OpenFlowKitDiagram {
  if (!canMutate(model) || model.direction === direction) return model
  const dirty = { ...model, direction, dirty: true }
  return { ...dirty, source: serializeOpenFlowKitMermaid(dirty) }
}

export function convertOpenFlowKitDiagram(model: OpenFlowKitDiagram): OpenFlowKitDiagram {
  if (model.importState !== 'editable_partial' || !model.diagramType) return model
  const nodes = model.diagramType === 'mindmap'
    ? normalizeMindmapDepths(model.nodes, model.edges)
    : model.nodes
  const dirty = {
    ...model,
    nodes,
    importState: 'editable_full' as const,
    diagnostics: [],
    dirty: true
  }
  return { ...dirty, source: serializeOpenFlowKitMermaid(dirty) }
}

function normalizeMindmapDepths(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  const incoming = new Set(edges.map((edge) => edge.target))
  const children = new Map<string, string[]>()
  for (const edge of edges) {
    children.set(edge.source, [...(children.get(edge.source) ?? []), edge.target])
  }
  const depth = new Map<string, number>()
  const queue = nodes.filter((node) => !incoming.has(node.id)).map((node) => ({ id: node.id, depth: 0 }))
  while (queue.length > 0) {
    const next = queue.shift()!
    if (depth.has(next.id)) continue
    depth.set(next.id, next.depth)
    for (const child of children.get(next.id) ?? []) {
      queue.push({ id: child, depth: next.depth + 1 })
    }
  }
  return nodes.map((node) => ({
    ...node,
    data: { ...node.data, mindmapDepth: depth.get(node.id) ?? 0 }
  }))
}

export function updateOpenFlowKitNodeLabel(
  model: OpenFlowKitDiagram,
  nodeId: string,
  label: string
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const nodes = model.nodes.map((node) => {
    if (node.id !== nodeId) return node
    const data = { ...node.data, label }
    if (typeof data.journeyTask === 'string') data.journeyTask = label
    if (typeof data.seqParticipantAlias === 'string') data.seqParticipantAlias = label
    return { ...node, data }
  })
  if (nodes.every((node, index) => node === model.nodes[index])) return model
  return withSerializedSource(model, nodes)
}

export function updateOpenFlowKitNodeShape(
  model: OpenFlowKitDiagram,
  nodeId: string,
  shape: NonNullable<FlowNode['data']['shape']>
): OpenFlowKitDiagram {
  if (!canMutate(model) || model.diagramType !== 'flowchart') return model
  const nodes = model.nodes.map((node) => node.id === nodeId
    ? { ...node, data: { ...node.data, shape } }
    : node)
  return withSerializedSource(model, nodes)
}
