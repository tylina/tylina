import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { expectDocumentNodes } from '../protocol/sidecar-response'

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

  test('converts exact provider-derived function argument metadata', () => {
    const mainFilePath = '/workspace/main.typ'
    const source = '#stack(spacing: 0.5em)'
    const argumentStart = source.indexOf('spacing')
    const valueStart = source.indexOf('0.5em')
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: source }
      }),
      sourceRevision: 3
    }
    const range = responseRange(mainFilePath, argumentStart, source.indexOf(')'))
    const valueRange = responseRange(mainFilePath, valueStart, valueStart + 5)

    const [argument] = expectDocumentNodes(workspace, {
      documentNodes: [{
        id: 'revision:3:file:19:/workspace/main.typ:root.0.arg0',
        sourceRevision: 3,
        moveScope: 'revision:3:file:19:/workspace/main.typ:root.0.args',
        kind: 'argument',
        preview: 'spacing: 0.5em',
        argument: {
          kind: 'named',
          name: 'spacing',
          preview: 'spacing: 0.5em',
          truncated: false,
          valuePreview: '0.5em',
          valueTruncated: false,
          range,
          valueRange
        },
        range,
        movable: false,
        duplicable: false,
        insertableBelow: false,
        children: []
      }]
    })

    expect(argument.argument).toMatchObject({
      kind: 'named',
      name: 'spacing',
      preview: 'spacing: 0.5em',
      valuePreview: '0.5em'
    })
    expect(source.slice(
      argument.argument!.valueRange.start.offset,
      argument.argument!.valueRange.end.offset
    )).toBe('0.5em')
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

function responseRange(filePath: string, start: number, end: number) {
  return {
    filePath,
    start: { path: filePath, line: 0, column: start, offset: start },
    end: { path: filePath, line: 0, column: end, offset: end }
  }
}
