import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { expectDocumentReuseItems } from '../protocol/sidecar-response'

describe('Tinymist document-reuse responses', () => {
  test('converts provider byte ranges to editor UTF-16 offsets', () => {
    const mainFilePath = '/workspace/main.typ'
    const source = '😀 #choices(1, 2)'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const startByte = Buffer.byteLength('😀 ')
    const endByte = Buffer.byteLength(source)

    expect(expectDocumentReuseItems(workspace, {
      documentReuseItems: [{
        id: 'reuse:1:19:/workspace/main.typ:5-19',
        sourceRevision: workspace.sourceRevision,
        callee: 'choices',
        summary: '1 · 2',
        range: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: startByte, offset: startByte },
          end: { path: mainFilePath, line: 0, column: endByte, offset: endByte }
        },
        occurrenceCount: 1
      }]
    })).toMatchObject([{
      callee: 'choices',
      range: {
        start: { offset: 3, line: 0, column: 3 },
        end: { offset: source.length, line: 0, column: source.length }
      }
    }])
  })

  test('rejects stale revisions and invalid occurrence counts', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '#choices(1, 2)' }
      }),
      sourceRevision: 7
    }
    const item = {
      id: 'reuse:6:19:/workspace/main.typ:0-14',
      sourceRevision: 6,
      callee: 'choices',
      summary: '1 · 2',
      range: {
        filePath: mainFilePath,
        start: { path: mainFilePath, line: 0, column: 0, offset: 0 },
        end: { path: mainFilePath, line: 0, column: 14, offset: 14 }
      },
      occurrenceCount: 1
    }

    expect(() => expectDocumentReuseItems(workspace, {
      documentReuseItems: [item]
    })).toThrow('Tinymist sidecar returned an invalid document reuse item')
    expect(() => expectDocumentReuseItems(workspace, {
      documentReuseItems: [{
        ...item,
        sourceRevision: workspace.sourceRevision,
        occurrenceCount: 0
      }]
    })).toThrow('Tinymist sidecar returned an invalid document reuse item')
  })
})
