import { describe, expect, it } from 'vitest'

import {
  appendOpenFlowKitNode,
  parseOpenFlowKitMermaid,
  serializeOpenFlowKitMermaid
} from '../../../../../packages/editor/src/mermaid-editor/openflowkit/model'

const ADVANCED_FIXTURES = [
  {
    type: 'flowchart',
    source: `flowchart TD
subgraph platform[Platform]
  subgraph api[API]
    gateway[Gateway] --> service[Service]
  end
end`
  },
  {
    type: 'flowchart',
    source: `flowchart TD
A[API]:::hot --> B[(DB)]
classDef hot fill:#f66,stroke:#333`
  },
  {
    type: 'stateDiagram',
    source: `stateDiagram-v2
state FanOut <<fork>>
state FanIn <<join>>
[*] --> FanOut
FanOut --> Idle
note right of Idle: Waiting
Idle --> FanIn
FanIn --> [*]`
  },
  {
    type: 'sequence',
    source: `sequenceDiagram
participant A
participant B
A->>B: Request
activate B
alt success
  B-->>A: Response
else failure
  B-->>A: Error
end
deactivate B`
  },
  {
    type: 'classDiagram',
    source: `classDiagram
class Repository~T~
class User
Repository~T~ "1" --> "*" User : stores`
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
  platform.root((Root))
    platform.api[[Child A]]
    platform.branch(Child B)`
  },
  {
    type: 'journey',
    source: `journey
title Incident Response
section Detect
  Alert fires: 5: SRE
section Resolve
  Mitigate: 3: SRE, Platform`
  },
  {
    type: 'architecture',
    source: `architecture-beta
title "Platform"
service api(server)[API]
service db(database)[Database]
api:R --> L:db`
  }
] as const

describe('OpenFlowKit Mermaid compatibility corpus', () => {
  it.each(ADVANCED_FIXTURES)(
    'keeps advanced $type source intact and editable',
    ({ source, type }) => {
      const parsed = parseOpenFlowKitMermaid(source)

      expect(parsed.importState).toBe('editable_full')
      expect(parsed.diagramType).toBe(type)
      expect(serializeOpenFlowKitMermaid(parsed)).toBe(source)

      const edited = appendOpenFlowKitNode(parsed)
      const reparsed = parseOpenFlowKitMermaid(edited.source)
      expect(reparsed.importState).toBe('editable_full')
      expect(reparsed.diagramType).toBe(type)
      expect(reparsed.nodes.length).toBe(parsed.nodes.length + 1)
    }
  )

  it.each([
    'flowchart TD\nA -->',
    'flowchart TD\nA --> B\nend',
    'sequenceDiagram\nparticipant A\nA->>',
    'classDiagram\nclass User\nUser -> Account'
  ])('does not enable semantic mutations for recovered source: %s', (source) => {
    const parsed = parseOpenFlowKitMermaid(source)

    expect(parsed.importState).not.toBe('editable_full')
    expect(appendOpenFlowKitNode(parsed)).toBe(parsed)
    expect(serializeOpenFlowKitMermaid(parsed)).toBe(source)
  })

  it('requires conversion for comments, links, and accessibility directives', () => {
    const source = `%% note
flowchart TD
A --> B
click A "https://example.com"
accTitle: Accessible title`
    const parsed = parseOpenFlowKitMermaid(source)

    expect(parsed.importState).toBe('editable_partial')
    expect(parsed.diagnostics).toEqual(expect.arrayContaining([
      expect.stringContaining('comments'),
      expect.stringContaining('accessibility')
    ]))
    expect(serializeOpenFlowKitMermaid(parsed)).toBe(source)
  })

  it('converts OpenFlowKit-only architecture extensions before semantic editing', () => {
    const source = `architecture-beta
person user(user)[User]
service api(server)[API]
user:R --> L:api : HTTPS`
    const parsed = parseOpenFlowKitMermaid(source)

    expect(parsed.importState).toBe('editable_partial')
    expect(parsed.diagnostics).toEqual(expect.arrayContaining([
      expect.stringContaining('node kinds'),
      expect.stringContaining('edge labels')
    ]))
  })
})
