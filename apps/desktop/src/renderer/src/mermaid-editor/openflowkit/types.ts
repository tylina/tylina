import type { Edge, MarkerType, Node } from '@xyflow/react'

import type { ClassRelationToken, ERRelationToken } from './relations'

export interface ErField {
  name: string
  dataType: string
  isPrimaryKey: boolean
  isForeignKey: boolean
  isNotNull?: boolean
  isUnique?: boolean
  referencesTable?: string
  referencesField?: string
}

export const DIAGRAM_TYPES = [
  'flowchart',
  'stateDiagram',
  'classDiagram',
  'erDiagram',
  'mindmap',
  'journey',
  'architecture',
  'sequence'
] as const

export type DiagramType = (typeof DIAGRAM_TYPES)[number]

export interface NodeData extends Record<string, unknown> {
  label: string
  subLabel?: string
  color?: string
  colorMode?: 'subtle' | 'filled'
  customColor?: string
  align?: 'left' | 'center' | 'right'
  shape?:
    | 'rectangle'
    | 'rounded'
    | 'capsule'
    | 'diamond'
    | 'hexagon'
    | 'cylinder'
    | 'ellipse'
    | 'parallelogram'
    | 'circle'
  width?: number
  height?: number
  classStereotype?: string
  classAttributes?: string[]
  classMethods?: string[]
  erFields?: Array<string | ErField>
  journeyTitle?: string
  journeySection?: string
  journeyActor?: string
  journeyTask?: string
  journeyScore?: number
  mindmapDepth?: number
  mindmapParentId?: string
  mindmapAlias?: string
  mindmapWrapper?:
    | 'double-circle'
    | 'double-square'
    | 'stadium'
    | 'subroutine'
    | 'square'
    | 'rounded'
    | 'hexagon'
  mindmapSide?: 'left' | 'right'
  mindmapBranchStyle?: 'curved' | 'straight'
  archTitle?: string
  archProvider?: string
  archProviderLabel?: string
  archResourceType?: string
  archEnvironment?: string
  archBoundaryId?: string
  archLayerRank?: number
  archLayerLabel?: string
  archZone?: string
  archTrustDomain?: string
  seqParticipantKind?: 'participant' | 'actor'
  seqParticipantAlias?: string
  seqMessageKind?: 'sync' | 'async' | 'return' | 'self' | 'create' | 'destroy'
  seqMessageFrom?: string
  seqMessageTo?: string
  seqMessageOrder?: number
  seqActivations?: Array<{ order: number; activate: boolean }>
  seqNoteTarget?: string
  seqNoteTargets?: string[]
  seqNotePosition?: 'over' | 'left' | 'right'
  seqFragment?: {
    type: 'alt' | 'loop' | 'opt' | 'par' | 'break' | 'critical'
    condition: string
    branchKind?: 'start' | 'else' | 'and' | 'option'
    edgeIds: string[]
  } | null
  seqFragmentId?: string
  sectionMermaidId?: string
  sectionMermaidTitle?: string
}

export interface EdgeData extends Record<string, unknown> {
  dashPattern?: 'solid' | 'dashed' | 'dotted' | 'dashdot'
  strokeWidth?: number
  archProtocol?: string
  archPort?: string
  archDirection?: '-->' | '<--' | '<-->'
  archSourceSide?: 'L' | 'R' | 'T' | 'B'
  archTargetSide?: 'L' | 'R' | 'T' | 'B'
  classRelation?: ClassRelationToken
  classRelationLabel?: string
  classRelationSourceCardinality?: string
  classRelationTargetCardinality?: string
  erRelation?: ERRelationToken
  erRelationLabel?: string
  mindmapBranchKind?: 'root' | 'branch'
  seqMessageKind?: 'sync' | 'async' | 'return' | 'self' | 'create' | 'destroy'
  seqFragment?: NodeData['seqFragment']
}

export type FlowNode = Node<NodeData>
export type FlowEdge = Edge<EdgeData>

export type MermaidDirection = 'TB' | 'LR' | 'RL' | 'BT'

export const OPENFLOWKIT_ARROW_CLOSED = 'arrowclosed' as MarkerType

export interface DiagramParseResult {
  nodes: FlowNode[]
  edges: FlowEdge[]
  error?: string
  direction?: MermaidDirection
  diagnostics?: string[]
}

export interface DiagramPlugin {
  id: DiagramType
  displayName: string
  parseMermaid(input: string): DiagramParseResult
}
