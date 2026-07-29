import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { expectDocumentNodes } from './sidecar-response'

describe('Tinymist document-node responses', () => {
  test('preserves provider-derived heading metadata', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '=== Method' }
      }),
      sourceRevision: 7
    }

    const [heading] = expectDocumentNodes(workspace, {
      documentNodes: [{
        id: 'revision:7:file:19:/workspace/main.typ:root.0',
        sourceRevision: 7,
        moveScope: 'revision:7:file:19:/workspace/main.typ:root',
        kind: 'heading',
        preview: '=== Method',
        heading: {
          level: 3,
          title: 'Method'
        },
        range: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: 0, offset: 0 },
          end: { path: mainFilePath, line: 0, column: 10, offset: 10 }
        },
        movable: true,
        duplicable: true,
        insertableBelow: true,
        children: []
      }]
    })

    expect(heading.heading).toEqual({
      level: 3,
      title: 'Method'
    })
  })

  test('rejects a node projection from a different canonical source revision', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '= Current' }
      }),
      sourceRevision: 7
    }

    expect(() => expectDocumentNodes(workspace, {
      documentNodes: [{
        id: 'revision:6:file:19:/workspace/main.typ:root.0',
        sourceRevision: 6,
        moveScope: 'revision:6:file:19:/workspace/main.typ:root',
        kind: 'heading',
        preview: 'Stale',
        range: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: 0, offset: 0 },
          end: { path: mainFilePath, line: 0, column: 9, offset: 9 }
        },
        movable: true,
        children: []
      }]
    })).toThrow('Tinymist sidecar returned an invalid document node')
  })
})
