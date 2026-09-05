import { describe, expect, test } from 'vitest'
import type { DocumentNode } from '@tylina/document-intelligence'

import {
  createWorkspaceAgentSemanticNodeContext
} from '../../../../../packages/editor/src/workspace-agent/semantic-node-context'

describe('workspace agent semantic node context', () => {
  test('captures an exact current provider node as a bounded automatic context', () => {
    const source = '= Methods\n\n#table(columns: 2)[A][B]'
    const start = source.indexOf('#table')
    const node = createNode({
      sourceRevision: 7,
      kind: 'table',
      preview: 'A two-column table',
      start,
      end: source.length
    })

    expect(createWorkspaceAgentSemanticNodeContext({
      workspaceRootPath: '/workspace',
      workspaceSourceRevision: 7,
      filePath: '/workspace/main.typ',
      source,
      node,
      selectionRequestId: 3
    })).toEqual({
      key: `semantic-node:7:3:${node.id}`,
      attachment: {
        kind: 'semantic-node',
        filePath: 'main.typ',
        nodeId: node.id,
        nodeKind: 'table',
        sourceRevision: 7,
        startLine: 3,
        endLine: 3,
        preview: 'A two-column table',
        source: '#table(columns: 2)[A][B]'
      }
    })
  })

  test('rejects stale, foreign, empty, and oversized provider ranges', () => {
    const source = '= Current'
    const currentNode = createNode({
      sourceRevision: 4,
      start: 0,
      end: source.length
    })
    const create = (node: DocumentNode, nextSource = source) =>
      createWorkspaceAgentSemanticNodeContext({
        workspaceRootPath: '/workspace',
        workspaceSourceRevision: 4,
        filePath: '/workspace/main.typ',
        source: nextSource,
        node,
        selectionRequestId: 1
      })

    expect(create({ ...currentNode, sourceRevision: 3 })).toBeNull()
    expect(create({
      ...currentNode,
      range: {
        ...currentNode.range,
        filePath: '/workspace/other.typ'
      }
    })).toBeNull()
    expect(create({
      ...currentNode,
      range: {
        ...currentNode.range,
        end: { ...currentNode.range.end, offset: 0 }
      }
    })).toBeNull()
    const oversizedSource = 'x'.repeat(128 * 1024 + 1)
    expect(create(createNode({
      sourceRevision: 4,
      start: 0,
      end: oversizedSource.length
    }), oversizedSource)).toBeNull()
    expect(create({
      ...currentNode,
      id: 'x'.repeat(8193)
    })).toBeNull()
    expect(create({
      ...currentNode,
      preview: 'x'.repeat(8193)
    })).toBeNull()
  })
})

function createNode({
  sourceRevision,
  kind = 'heading',
  preview = 'Current',
  start,
  end
}: {
  sourceRevision: number
  kind?: DocumentNode['kind']
  preview?: string
  start: number
  end: number
}): DocumentNode {
  return {
    id: `main.typ:${start}-${end}:${kind}`,
    sourceRevision,
    moveScope: 'main.typ:root',
    kind,
    preview,
    range: {
      filePath: '/workspace/main.typ',
      start: {
        path: '/workspace/main.typ',
        offset: start,
        line: 0,
        column: start
      },
      end: {
        path: '/workspace/main.typ',
        offset: end,
        line: 0,
        column: end
      }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}
