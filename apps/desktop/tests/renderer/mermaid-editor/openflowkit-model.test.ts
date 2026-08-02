import { describe, expect, it } from 'vitest'

import {
  appendOpenFlowKitNode,
  connectOpenFlowKitNodes,
  convertOpenFlowKitDiagram,
  parseOpenFlowKitMermaid,
  removeOpenFlowKitNode,
  serializeOpenFlowKitMermaid,
  updateOpenFlowKitNodeLabel
} from '../../../src/renderer/src/mermaid-editor/openflowkit/model'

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
})
