import { describe, expect, test } from 'vitest'

import {
  appendMermaidFlowchartEdge,
  appendMermaidFlowchartNode,
  connectMermaidFlowchartNodes,
  createDefaultMermaidFlowchart,
  removeMermaidFlowchartEdge,
  removeMermaidFlowchartNode,
  serializeMermaidFlowchart
} from '../../../src/renderer/src/mermaid-editor/flowchart-model'

describe('Mermaid flowchart model', () => {
  test('serializes structured nodes and edges as maintainable Mermaid source', () => {
    expect(serializeMermaidFlowchart({
      direction: 'LR',
      nodes: [
        { id: 1, label: 'Start', shape: 'rounded' },
        { id: 2, label: 'A "quoted" choice', shape: 'diamond' }
      ],
      edges: [{ id: 1, from: 1, to: 2, label: 'Yes | maybe' }]
    })).toBe([
      'flowchart LR',
      '  N1("Start")',
      '  N2{"A &quot;quoted&quot; choice"}',
      '  N1 -->|Yes &#124; maybe| N2'
    ].join('\n'))
  })

  test('keeps graph references consistent as nodes and connections change', () => {
    const withNode = appendMermaidFlowchartNode(createDefaultMermaidFlowchart())
    const withEdge = appendMermaidFlowchartEdge(withNode)
    const withoutFirstNode = removeMermaidFlowchartNode(withEdge, 1)

    expect(withNode.nodes.at(-1)).toEqual({ id: 3, label: 'Node 3', shape: 'rectangle' })
    expect(withEdge.edges.at(-1)).toEqual({ id: 2, from: 1, to: 2, label: '' })
    expect(withoutFirstNode.nodes.map((node) => node.id)).toEqual([2, 3])
    expect(withoutFirstNode.edges).toEqual([])
  })

  test('creates and removes a connection drawn between exact canvas nodes', () => {
    const model = appendMermaidFlowchartNode(createDefaultMermaidFlowchart())
    const connected = connectMermaidFlowchartNodes(model, 3, 1)

    expect(connected.edges.at(-1)).toEqual({ id: 2, from: 3, to: 1, label: '' })
    expect(removeMermaidFlowchartEdge(connected, 2).edges).toEqual(model.edges)
    expect(connectMermaidFlowchartNodes(model, 99, 1)).toBe(model)
  })
})
