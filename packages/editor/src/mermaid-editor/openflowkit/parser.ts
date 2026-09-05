import { ARCHITECTURE_PLUGIN } from './plugins/architecture'
import { CLASS_DIAGRAM_PLUGIN } from './plugins/class-diagram'
import { ER_DIAGRAM_PLUGIN } from './plugins/er-diagram'
import { FLOWCHART_PLUGIN } from './plugins/flowchart'
import { JOURNEY_PLUGIN } from './plugins/journey'
import { MINDMAP_PLUGIN } from './plugins/mindmap'
import { SEQUENCE_PLUGIN } from './plugins/sequence'
import { STATE_DIAGRAM_PLUGIN } from './plugins/state-diagram'
import type { DiagramParseResult, DiagramPlugin, DiagramType } from './types'

const PLUGINS = new Map<DiagramType, DiagramPlugin>([
  FLOWCHART_PLUGIN,
  STATE_DIAGRAM_PLUGIN,
  CLASS_DIAGRAM_PLUGIN,
  ER_DIAGRAM_PLUGIN,
  MINDMAP_PLUGIN,
  JOURNEY_PLUGIN,
  ARCHITECTURE_PLUGIN,
  SEQUENCE_PLUGIN
].map((plugin) => [plugin.id, plugin]))

export interface OpenFlowKitParseResult extends DiagramParseResult {
  diagramType: DiagramType | null
  rawType: string | null
}

function diagramTypeForHeader(header: string): DiagramType | null {
  if (/^(?:flowchart|graph)$/i.test(header)) return 'flowchart'
  if (/^stateDiagram(?:-v2)?$/i.test(header)) return 'stateDiagram'
  if (/^classDiagram$/i.test(header)) return 'classDiagram'
  if (/^erDiagram$/i.test(header)) return 'erDiagram'
  if (/^mindmap$/i.test(header)) return 'mindmap'
  if (/^journey$/i.test(header)) return 'journey'
  if (/^architecture(?:-beta)?$/i.test(header)) return 'architecture'
  if (/^sequenceDiagram$/i.test(header)) return 'sequence'
  return null
}

function firstMermaidHeader(source: string): string | null {
  for (const rawLine of source.replaceAll('\r\n', '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('%%')) continue
    return line.match(/^([A-Za-z][\w-]*)\b/)?.[1] ?? null
  }
  return null
}

export function parseMermaidWithOpenFlowKit(source: string): OpenFlowKitParseResult {
  const rawType = firstMermaidHeader(source)
  const diagramType = rawType ? diagramTypeForHeader(rawType) : null
  if (!diagramType) {
    return {
      diagramType: null,
      rawType,
      nodes: [],
      edges: [],
      error: rawType
        ? `Mermaid ${rawType} is not supported in the visual canvas.`
        : 'Mermaid source is missing a diagram type declaration.'
    }
  }

  const plugin = PLUGINS.get(diagramType)
  if (!plugin) {
    return {
      diagramType,
      rawType,
      nodes: [],
      edges: [],
      error: `OpenFlowKit does not have a ${diagramType} plugin.`
    }
  }

  return { ...plugin.parseMermaid(source), diagramType, rawType }
}
