import { describe, expect, test } from 'vitest'

import { createMermaidFlowchartNodePositions } from '../../../src/renderer/src/mermaid-editor/flowchart-layout'
import { createDecisionMermaidFlowchart } from '../../../src/renderer/src/mermaid-editor/flowchart-model'

describe('Mermaid flowchart layout', () => {
  test('lays out a cyclic flowchart by explicit graph reachability and direction', () => {
    const topDown = createDecisionMermaidFlowchart()
    const leftRight = { ...topDown, direction: 'LR' as const }

    expect(createMermaidFlowchartNodePositions(topDown)).toEqual({
      1: { x: 0, y: 0 },
      2: { x: 0, y: 125 },
      3: { x: 0, y: 250 }
    })
    expect(createMermaidFlowchartNodePositions(leftRight)).toEqual({
      1: { x: 0, y: 0 },
      2: { x: 205, y: 0 },
      3: { x: 410, y: 0 }
    })
  })
})
