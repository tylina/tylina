import { describe, expect, it } from 'vitest'

import {
  buildOpenFlowKitElkGraph,
  collectOpenFlowKitElkPositions,
  fallbackOpenFlowKitPositions
} from '../../../../../packages/editor/src/mermaid-editor/openflowkit/layout-graph'
import { parseOpenFlowKitMermaid } from '../../../../../packages/editor/src/mermaid-editor/openflowkit/model'

describe('OpenFlowKit ELK layout graph', () => {
  it('keeps direction and ordinary edges in a compact worker payload', () => {
    const diagram = parseOpenFlowKitMermaid('flowchart LR\n  A[One] --> B[Two]')
    const graph = buildOpenFlowKitElkGraph(diagram)

    expect(graph.layoutOptions?.['elk.direction']).toBe('RIGHT')
    expect(graph.children?.map((node) => node.id)).toEqual(['A', 'B'])
    expect(graph.edges?.[0]).toMatchObject({ sources: ['A'], targets: ['B'] })
  })

  it('converts nested ELK coordinates to absolute canvas positions', () => {
    const positions = collectOpenFlowKitElkPositions({
      id: 'root',
      children: [
        {
          id: 'group',
          x: 20,
          y: 30,
          children: [{ id: 'child', x: 8, y: 12 }]
        }
      ]
    })

    expect(positions).toEqual({
      group: { x: 20, y: 30 },
      child: { x: 28, y: 42 }
    })
  })

  it('keeps nodes visibly separated when the layout worker is unavailable', () => {
    const vertical = parseOpenFlowKitMermaid('flowchart TD\n  A --> B\n  B --> C')
    const horizontal = parseOpenFlowKitMermaid('flowchart LR\n  A --> B\n  B --> C')

    expect(fallbackOpenFlowKitPositions(vertical)).toEqual({
      A: { x: 0, y: 0 },
      B: { x: 0, y: 148 },
      C: { x: 0, y: 296 }
    })
    expect(fallbackOpenFlowKitPositions(horizontal)).toEqual({
      A: { x: 0, y: 0 },
      B: { x: 250, y: 0 },
      C: { x: 500, y: 0 }
    })
  })
})
