import { parseMermaidWithOpenFlowKit } from './parser'
import { toMermaid } from './serializer'
import { sanitizeId } from './formatting'
import {
  OPENFLOWKIT_ARROW_CLOSED,
  type DiagramType,
  type EdgeData,
  type FlowEdge,
  type FlowNode,
  type MermaidDirection,
  type NodeData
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

export interface OpenFlowKitClipboard {
  diagramType: DiagramType
  nodes: FlowNode[]
  edges: FlowEdge[]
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

function uniqueCopiedNodeId(occupied: Set<string>, sourceId: string): string {
  const base = `${sourceId}_copy`
  let candidate = base
  let suffix = 2
  while (occupied.has(candidate)) {
    candidate = `${base}_${suffix}`
    suffix += 1
  }
  occupied.add(candidate)
  return candidate
}

function uniqueEdgeId(occupied: Set<string>, source: string, target: string): string {
  const base = `edge-${source}-${target}`
  let candidate = base
  let suffix = 2
  while (occupied.has(candidate)) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  occupied.add(candidate)
  return candidate
}

function cloneNode(node: FlowNode): FlowNode {
  return {
    ...node,
    position: { ...node.position },
    data: {
      ...node.data,
      classAttributes: node.data.classAttributes ? [...node.data.classAttributes] : undefined,
      classMethods: node.data.classMethods ? [...node.data.classMethods] : undefined,
      erFields: node.data.erFields?.map((field) => typeof field === 'string'
        ? field
        : { ...field }),
      seqActivations: node.data.seqActivations?.map((activation) => ({ ...activation })),
      seqFragment: node.data.seqFragment
        ? { ...node.data.seqFragment, edgeIds: [...node.data.seqFragment.edgeIds] }
        : node.data.seqFragment
    },
    style: node.style ? { ...node.style } : undefined
  }
}

function cloneEdge(edge: FlowEdge): FlowEdge {
  return {
    ...edge,
    data: edge.data ? {
      ...edge.data,
      seqFragment: edge.data.seqFragment
        ? { ...edge.data.seqFragment, edgeIds: [...edge.data.seqFragment.edgeIds] }
        : edge.data.seqFragment
    } : undefined,
    style: edge.style ? { ...edge.style } : undefined,
    markerStart: edge.markerStart && typeof edge.markerStart === 'object'
      ? { ...edge.markerStart }
      : edge.markerStart,
    markerEnd: edge.markerEnd && typeof edge.markerEnd === 'object'
      ? { ...edge.markerEnd }
      : edge.markerEnd
  }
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

export function appendOpenFlowKitNode(
  model: OpenFlowKitDiagram,
  position?: { x: number; y: number }
): OpenFlowKitDiagram {
  if (!canMutate(model) || !model.diagramType) return model
  const id = uniqueNodeId(model)
  const last = model.nodes.at(-1)
  const nextPosition = position ?? {
    x: (last?.position.x ?? -220) + 220,
    y: last?.position.y ?? 0
  }
  return withSerializedSource(model, [
    ...model.nodes,
    nativeNode(model.diagramType, id, nextPosition)
  ])
}

export function appendOpenFlowKitConnectedNode(
  model: OpenFlowKitDiagram,
  sourceNodeId: string
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const sourceNode = model.nodes.find((node) => node.id === sourceNodeId)
  if (!sourceNode) return model
  const appended = appendOpenFlowKitNode(model, {
    x: sourceNode.position.x + 230,
    y: sourceNode.position.y + 80
  })
  const addedNode = appended.nodes.find((node) => !model.nodes.some((current) => current.id === node.id))
  if (!addedNode || model.diagramType === 'journey') return appended
  return connectOpenFlowKitNodes(appended, sourceNodeId, addedNode.id)
}

export function wrapOpenFlowKitSelectionInSection(
  model: OpenFlowKitDiagram,
  nodeIds: readonly string[]
): OpenFlowKitDiagram {
  if (!canMutate(model) || model.diagramType !== 'flowchart') return model
  const selected = new Set(nodeIds)
  const selectedNodes = model.nodes.filter((node) => (
    selected.has(node.id) && node.type !== 'section' && node.type !== 'group'
  ))
  if (selectedNodes.length === 0) return model
  const occupied = new Set(model.nodes.map((node) => node.id))
  let number = 1
  while (occupied.has(`Group${number}`)) number += 1
  const id = `Group${number}`
  const section: FlowNode = {
    id,
    type: 'section',
    position: {
      x: Math.min(...selectedNodes.map((node) => node.position.x)) - 40,
      y: Math.min(...selectedNodes.map((node) => node.position.y)) - 40
    },
    data: { label: `Group ${number}`, sectionMermaidId: id, sectionMermaidTitle: `Group ${number}` }
  }
  const nodes = [
    ...model.nodes.map((node) => selected.has(node.id) ? { ...node, parentId: id } : node),
    section
  ]
  return withSerializedSource(model, nodes)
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

export function removeOpenFlowKitSelection(
  model: OpenFlowKitDiagram,
  nodeIds: readonly string[],
  edgeIds: readonly string[]
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const selectedNodes = new Set(nodeIds)
  const selectedEdges = new Set(edgeIds)
  if (model.nodes.length - selectedNodes.size < 1) return model
  const nodes = model.nodes.filter((node) => !selectedNodes.has(node.id))
  const edges = model.edges.filter((edge) => (
    !selectedEdges.has(edge.id) &&
    !selectedNodes.has(edge.source) &&
    !selectedNodes.has(edge.target)
  ))
  if (nodes.length === model.nodes.length && edges.length === model.edges.length) return model
  return withSerializedSource(model, nodes, edges)
}

export function copyOpenFlowKitSelection(
  model: OpenFlowKitDiagram,
  nodeIds: readonly string[]
): OpenFlowKitClipboard | null {
  if (!model.diagramType) return null
  const selected = new Set(nodeIds)
  const nodes = model.nodes.filter((node) => selected.has(node.id)).map(cloneNode)
  if (nodes.length === 0) return null
  const edges = model.edges
    .filter((edge) => selected.has(edge.source) && selected.has(edge.target))
    .map(cloneEdge)
  return { diagramType: model.diagramType, nodes, edges }
}

export function pasteOpenFlowKitSelection(
  model: OpenFlowKitDiagram,
  clipboard: OpenFlowKitClipboard | null
): OpenFlowKitDiagram {
  if (
    !canMutate(model) ||
    !clipboard ||
    clipboard.diagramType !== model.diagramType ||
    clipboard.nodes.length === 0
  ) return model

  const occupiedNodeIds = new Set(model.nodes.map((node) => node.id))
  const occupiedEdgeIds = new Set(model.edges.map((edge) => edge.id))
  const idMap = new Map<string, string>()
  for (const node of clipboard.nodes) {
    idMap.set(node.id, uniqueCopiedNodeId(occupiedNodeIds, node.id))
  }
  const nodes = clipboard.nodes.map((sourceNode) => {
    const node = cloneNode(sourceNode)
    const id = idMap.get(sourceNode.id)!
    const parentId = sourceNode.parentId
      ? (idMap.get(sourceNode.parentId) ?? sourceNode.parentId)
      : undefined
    return {
      ...node,
      id,
      parentId,
      position: { x: node.position.x + 40, y: node.position.y + 80 }
    }
  })
  const maxSequenceOrder = Math.max(0, ...model.edges.map((edge) => (
    typeof edge.data?.seqMessageOrder === 'number' ? edge.data.seqMessageOrder : 0
  )))
  const edges: FlowEdge[] = []
  clipboard.edges.forEach((sourceEdge, index) => {
    const edge = cloneEdge(sourceEdge)
    const source = idMap.get(sourceEdge.source)
    const target = idMap.get(sourceEdge.target)
    if (!source || !target) return
    const id = uniqueEdgeId(occupiedEdgeIds, source, target)
    edges.push({
      ...edge,
      id,
      source,
      target,
      data: {
        ...edge.data,
        ...(typeof edge.data?.seqMessageOrder === 'number'
          ? { seqMessageOrder: maxSequenceOrder + index + 1 }
          : {})
      }
    })
  })
  return withSerializedSource(model, [...model.nodes, ...nodes], [...model.edges, ...edges])
}

export function duplicateOpenFlowKitSelection(
  model: OpenFlowKitDiagram,
  nodeIds: readonly string[]
): OpenFlowKitDiagram {
  return pasteOpenFlowKitSelection(model, copyOpenFlowKitSelection(model, nodeIds))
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

export function updateOpenFlowKitEdge(
  model: OpenFlowKitDiagram,
  edgeId: string,
  updates: {
    source?: string
    target?: string
    label?: string
    data?: Partial<EdgeData>
  }
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const nodeIds = new Set(model.nodes.map((node) => node.id))
  if (updates.source && !nodeIds.has(updates.source)) return model
  if (updates.target && !nodeIds.has(updates.target)) return model
  const edges = model.edges.map((edge) => {
    if (edge.id !== edgeId) return edge
    const label = updates.label ?? edge.label
    return {
      ...edge,
      ...updates,
      data: {
        ...edge.data,
        ...updates.data,
        ...(model.diagramType === 'classDiagram' && updates.label !== undefined
          ? { classRelationLabel: updates.label }
          : {}),
        ...(model.diagramType === 'erDiagram' && updates.label !== undefined
          ? { erRelationLabel: updates.label }
          : {})
      },
      label
    }
  })
  if (edges.every((edge, index) => edge === model.edges[index])) return model
  return withSerializedSource(model, model.nodes, edges)
}

export function reverseOpenFlowKitEdge(
  model: OpenFlowKitDiagram,
  edgeId: string
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const edges = model.edges.map((edge) => {
    if (edge.id !== edgeId) return edge
    const data = { ...edge.data }
    if (model.diagramType === 'classDiagram') {
      const sourceCardinality = data.classRelationSourceCardinality
      data.classRelationSourceCardinality = data.classRelationTargetCardinality
      data.classRelationTargetCardinality = sourceCardinality
    }
    if (model.diagramType === 'architecture') {
      const sourceSide = data.archSourceSide
      data.archSourceSide = data.archTargetSide
      data.archTargetSide = sourceSide
    }
    return {
      ...edge,
      source: edge.target,
      target: edge.source,
      sourceHandle: edge.targetHandle,
      targetHandle: edge.sourceHandle,
      data
    }
  })
  if (edges.every((edge, index) => edge === model.edges[index])) return model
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

export function updateOpenFlowKitNode(
  model: OpenFlowKitDiagram,
  nodeId: string,
  updates: Partial<NodeData>
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const nodes = model.nodes.map((node) => {
    if (node.id !== nodeId) return node
    const data = { ...node.data, ...updates }
    if (updates.label !== undefined) {
      if (node.data.journeyTask === node.data.label) data.journeyTask = updates.label
      if (node.data.seqParticipantAlias === node.data.label) {
        data.seqParticipantAlias = updates.label
      }
    }
    return { ...node, data }
  })
  if (nodes.every((node, index) => node === model.nodes[index])) return model
  return withSerializedSource(model, nodes)
}

export function renameOpenFlowKitNode(
  model: OpenFlowKitDiagram,
  nodeId: string,
  requestedId: string
): OpenFlowKitDiagram {
  if (!canMutate(model)) return model
  const nextId = sanitizeId(requestedId.trim()).replaceAll(' ', '_')
  if (!nextId || nextId === nodeId || model.nodes.some((node) => node.id === nextId)) return model
  if (!model.nodes.some((node) => node.id === nodeId)) return model
  const nodes = model.nodes.map((node) => {
    const data = { ...node.data }
    if (data.mindmapParentId === nodeId) data.mindmapParentId = nextId
    if (data.archBoundaryId === nodeId) data.archBoundaryId = nextId
    if (data.seqNoteTarget === nodeId) data.seqNoteTarget = nextId
    if (data.seqMessageFrom === nodeId) data.seqMessageFrom = nextId
    if (data.seqMessageTo === nodeId) data.seqMessageTo = nextId
    if (Array.isArray(data.seqNoteTargets)) {
      data.seqNoteTargets = data.seqNoteTargets.map((target) => target === nodeId ? nextId : target)
    }
    const stateNoteTarget = data.stateNoteTarget
    if (stateNoteTarget === nodeId) data.stateNoteTarget = nextId
    if (node.id !== nodeId) {
      return {
        ...node,
        parentId: node.parentId === nodeId ? nextId : node.parentId,
        data
      }
    }
    if (data.label === nodeId) data.label = nextId
    return { ...node, id: nextId, data }
  })
  const edges = model.edges.map((edge) => ({
    ...edge,
    source: edge.source === nodeId ? nextId : edge.source,
    target: edge.target === nodeId ? nextId : edge.target
  }))
  return withSerializedSource(model, nodes, edges)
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
