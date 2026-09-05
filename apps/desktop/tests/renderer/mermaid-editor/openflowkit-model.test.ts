import { describe, expect, it } from 'vitest'

import {
  appendOpenFlowKitNode,
  appendOpenFlowKitConnectedNode,
  copyOpenFlowKitSelection,
  connectOpenFlowKitNodes,
  convertOpenFlowKitDiagram,
  duplicateOpenFlowKitSelection,
  pasteOpenFlowKitSelection,
  parseOpenFlowKitMermaid,
  removeOpenFlowKitNode,
  renameOpenFlowKitNode,
  reverseOpenFlowKitEdge,
  serializeOpenFlowKitMermaid,
  updateOpenFlowKitEdge,
  updateOpenFlowKitNode,
  updateOpenFlowKitNodeLabel,
  wrapOpenFlowKitSelectionInSection
} from '../../../../../packages/editor/src/mermaid-editor/openflowkit/model'

const FIXTURES = [
  {
    type: 'flowchart',
    source: `flowchart LR
  subgraph client[Client]
    A([Start]) --> B{Ready?}
  end
  B -->|yes| C[(Database)]`
  },
  {
    type: 'stateDiagram',
    source: `stateDiagram-v2
  [*] --> Idle
  Idle --> Running : start
  Running --> [*]`
  },
  {
    type: 'classDiagram',
    source: `classDiagram
  class User {
    +id: UUID
    +save(): void
  }
  class Account
  User --> Account : owns`
  },
  {
    type: 'erDiagram',
    source: `erDiagram
  CUSTOMER {
    uuid id PK
  }
  ORDER {
    uuid id PK
  }
  CUSTOMER ||--o{ ORDER : places`
  },
  {
    type: 'mindmap',
    source: `mindmap
  root((Roadmap))
    Product
      Canvas
    Delivery`
  },
  {
    type: 'journey',
    source: `journey
  title Checkout
  section Happy path
    Search: 5: Buyer
    Pay: 3: Buyer`
  },
  {
    type: 'architecture',
    source: `architecture-beta
  group cloud[Cloud]
  service api(server)[API] in cloud
  service db(database)[Database] in cloud
  api:R --> L:db`
  },
  {
    type: 'sequence',
    source: `sequenceDiagram
  participant A as Alice
  participant B as Bob
  A->>B: Hello
  B-->>A: Hi`
  }
] as const

describe('OpenFlowKit Mermaid model', () => {
  it.each(FIXTURES)('parses and round-trips $type diagrams', ({ source, type }) => {
    const parsed = parseOpenFlowKitMermaid(source)

    expect(parsed.diagramType).toBe(type)
    expect(parsed.importState).toBe('editable_full')
    expect(parsed.nodes.length).toBeGreaterThan(0)
    expect(parsed.source).toBe(source)

    const serialized = serializeOpenFlowKitMermaid(parsed)
    const reparsed = parseOpenFlowKitMermaid(serialized)
    expect(reparsed.diagramType).toBe(type)
    expect(reparsed.importState).toBe('editable_full')
    expect(reparsed.nodes).toHaveLength(parsed.nodes.length)
    expect(reparsed.edges).toHaveLength(parsed.edges.length)
  })

  it('keeps existing source byte-for-byte until a semantic canvas edit happens', () => {
    const source = '%% keep this comment\nflowchart TD\n  A[First]    -->    B[Second]\n'
    const parsed = parseOpenFlowKitMermaid(source)

    expect(parsed.source).toBe(source)
    expect(serializeOpenFlowKitMermaid(parsed)).toBe(source)
    expect(parsed.importState).toBe('editable_partial')
    expect(updateOpenFlowKitNodeLabel(parsed, 'A', 'Changed')).toBe(parsed)

    const edited = updateOpenFlowKitNodeLabel(
      convertOpenFlowKitDiagram(parsed),
      'A',
      'Changed'
    )
    expect(edited.source).not.toBe(source)
    expect(edited.source).toContain('Changed')
    expect(parseOpenFlowKitMermaid(edited.source).nodes).toHaveLength(2)
  })

  it('does not present unsupported Mermaid families as editable canvases', () => {
    const parsed = parseOpenFlowKitMermaid('gantt\n  title Release\n  section Work\n  Ship: done, 2026-01-01, 1d')

    expect(parsed.importState).toBe('unsupported_family')
    expect(parsed.nodes).toHaveLength(0)
    expect(parsed.source).toContain('gantt')
  })

  it('marks recovered syntax as partial instead of silently normalizing it', () => {
    const parsed = parseOpenFlowKitMermaid(`mindmap
  Root
       Indentation jump`)

    expect(parsed.importState).toBe('editable_partial')
    expect(parsed.diagnostics.length).toBeGreaterThan(0)
    expect(serializeOpenFlowKitMermaid(parsed)).toBe(parsed.source)
  })

  it.each(FIXTURES)('adds a native $type node without changing diagram family', ({ source, type }) => {
    const parsed = parseOpenFlowKitMermaid(source)
    const next = appendOpenFlowKitNode(parsed)
    const reparsed = parseOpenFlowKitMermaid(next.source)

    expect(reparsed.diagramType).toBe(type)
    expect(reparsed.nodes.length).toBe(parsed.nodes.length + 1)
    expect(reparsed.importState).toBe('editable_full')
  })

  it('connects and deletes flowchart nodes through ordinary Mermaid source', () => {
    const parsed = parseOpenFlowKitMermaid('flowchart TD\n  A[One]\n  B[Two]')
    const connected = connectOpenFlowKitNodes(parsed, 'A', 'B')
    expect(parseOpenFlowKitMermaid(connected.source).edges).toHaveLength(1)

    const removed = removeOpenFlowKitNode(connected, 'A')
    const reparsed = parseOpenFlowKitMermaid(removed.source)
    expect(reparsed.nodes.map((node) => node.id)).toEqual(['B'])
    expect(reparsed.edges).toHaveLength(0)
  })

  it('requires an explicit conversion before editing partially recovered source', () => {
    const parsed = parseOpenFlowKitMermaid(`mindmap
  Root
       Indentation jump`)
    expect(appendOpenFlowKitNode(parsed)).toBe(parsed)

    const converted = convertOpenFlowKitDiagram(parsed)
    expect(converted.importState).toBe('editable_full')
    expect(converted.source).not.toBe(parsed.source)
    expect(parseOpenFlowKitMermaid(converted.source).importState).toBe('editable_full')
  })

  it('duplicates a multi-node selection with its internal connections', () => {
    const parsed = parseOpenFlowKitMermaid(`flowchart LR
  A[One] --> B[Two]
  B --> C[Three]`)
    const duplicated = duplicateOpenFlowKitSelection(parsed, ['A', 'B'])
    const reparsed = parseOpenFlowKitMermaid(duplicated.source)

    expect(reparsed.nodes.map((node) => node.id)).toEqual([
      'A', 'B', 'C', 'A_copy', 'B_copy'
    ])
    expect(reparsed.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ['A', 'B'],
      ['B', 'C'],
      ['A_copy', 'B_copy']
    ])
  })

  it('copies a semantic fragment and pastes independent Mermaid nodes', () => {
    const source = parseOpenFlowKitMermaid(`classDiagram
  class User {
    +id: UUID
  }
  class Team
  User --> Team : belongs to`)
    const clipboard = copyOpenFlowKitSelection(source, ['User', 'Team'])
    const pasted = pasteOpenFlowKitSelection(source, clipboard)
    const reparsed = parseOpenFlowKitMermaid(pasted.source)

    expect(reparsed.nodes.map((node) => node.id)).toEqual([
      'User', 'Team', 'User_copy', 'Team_copy'
    ])
    expect(reparsed.nodes.find((node) => node.id === 'User_copy')?.data.classAttributes)
      .toEqual(['+id: UUID'])
    expect(reparsed.edges.at(-1)).toMatchObject({
      source: 'User_copy',
      target: 'Team_copy',
      label: 'belongs to'
    })
  })

  it('updates family-specific node and edge properties through ordinary Mermaid', () => {
    const source = parseOpenFlowKitMermaid(`erDiagram
  USER {
    uuid id PK
  }
  TEAM {
    uuid id PK
  }
  USER ||--o{ TEAM : joins`)
    const nodeEdited = updateOpenFlowKitNode(source, 'USER', {
      erFields: [{
        name: 'email',
        dataType: 'string',
        isPrimaryKey: false,
        isForeignKey: false,
        isUnique: true
      }]
    })
    const edgeEdited = updateOpenFlowKitEdge(nodeEdited, nodeEdited.edges[0].id, {
      label: 'owns',
      data: { erRelation: '||--||' }
    })
    const reparsed = parseOpenFlowKitMermaid(edgeEdited.source)

    expect(reparsed.nodes.find((node) => node.id === 'USER')?.data.erFields)
      .toEqual([expect.objectContaining({ name: 'email', dataType: 'string', isUnique: true })])
    expect(reparsed.edges[0]).toMatchObject({
      label: 'owns',
      data: expect.objectContaining({ erRelation: '||--||' })
    })
  })

  it('reverses an edge while preserving its semantic properties', () => {
    const source = parseOpenFlowKitMermaid('flowchart LR\n  A -->|review| B')
    const reversed = reverseOpenFlowKitEdge(source, source.edges[0].id)
    const reparsed = parseOpenFlowKitMermaid(reversed.source)

    expect(reparsed.edges[0]).toMatchObject({ source: 'B', target: 'A', label: 'review' })
  })

  it('renames a node and every semantic reference to it', () => {
    const source = parseOpenFlowKitMermaid('flowchart LR\n  A[One] --> B[Two]\n  B --> C[Three]')
    const renamed = renameOpenFlowKitNode(source, 'B', 'Review')
    const reparsed = parseOpenFlowKitMermaid(renamed.source)

    expect(reparsed.nodes.map((node) => node.id)).toEqual(['A', 'Review', 'C'])
    expect(reparsed.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ['A', 'Review'],
      ['Review', 'C']
    ])
  })

  it('adds a connected child and wraps flowchart selections in an ordinary subgraph', () => {
    const mindmap = parseOpenFlowKitMermaid('mindmap\n  Root')
    const child = appendOpenFlowKitConnectedNode(mindmap, mindmap.nodes[0].id)
    const reparsedMindmap = parseOpenFlowKitMermaid(child.source)
    expect(reparsedMindmap.nodes).toHaveLength(2)
    expect(reparsedMindmap.edges).toHaveLength(1)

    const flowchart = parseOpenFlowKitMermaid('flowchart LR\n  A --> B\n  B --> C')
    const grouped = wrapOpenFlowKitSelectionInSection(flowchart, ['A', 'B'])
    expect(grouped.source).toContain('subgraph Group')
    const reparsedFlowchart = parseOpenFlowKitMermaid(grouped.source)
    const section = reparsedFlowchart.nodes.find((node) => node.type === 'section')
    expect(section).toBeDefined()
    expect(reparsedFlowchart.nodes.filter((node) => node.parentId === section?.id)
      .map((node) => node.id)).toEqual(['A', 'B'])
  })
})
