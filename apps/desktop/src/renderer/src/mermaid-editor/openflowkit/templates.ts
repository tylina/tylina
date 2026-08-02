export const DEFAULT_MERMAID_SOURCE = `flowchart TD
  Start([Start]) --> Finish[Finish]`

export const OPENFLOWKIT_MERMAID_TEMPLATES = [
  {
    name: 'flowchart',
    source: `flowchart LR
  Start([Start]) --> Decide{Ready?}
  Decide -->|Yes| Finish[Finish]
  Decide -->|No| Start`
  },
  {
    name: 'sequence',
    source: `sequenceDiagram
  participant A as Alice
  participant B as Bob
  A->>B: Hello
  B-->>A: Hi`
  },
  {
    name: 'class',
    source: `classDiagram
  class Document
  class Editor
  Editor --> Document`
  },
  {
    name: 'state',
    source: `stateDiagram-v2
  [*] --> Editing
  Editing --> Preview
  Preview --> Editing`
  },
  {
    name: 'er',
    source: `erDiagram
  AUTHOR ||--o{ DOCUMENT : writes
  AUTHOR {
    string name
  }
  DOCUMENT {
    string title
  }`
  },
  {
    name: 'mindmap',
    source: `mindmap
  root((Idea))
    Research
    Draft
    Review`
  },
  {
    name: 'journey',
    source: `journey
  title Writing flow
  section Draft
    Research: 5: Author
    Write: 3: Author`
  },
  {
    name: 'architecture',
    source: `architecture-beta
  group cloud[Cloud]
  service api(server)[API] in cloud
  service db(database)[Database] in cloud
  api:R --> L:db`
  }
] as const

export type OpenFlowKitTemplate = (typeof OPENFLOWKIT_MERMAID_TEMPLATES)[number]
