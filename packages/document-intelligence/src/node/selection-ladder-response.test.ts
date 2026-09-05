import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { convertSelectionLadderRangesResponse } from '../protocol/selection-ladder-response'

const mainFilePath = '/workspace/main.typ'

describe('selection ladder sidecar response', () => {
  test('preserves provider select-all and clipboard metadata across UTF-8 offsets', () => {
    const source = '😀\n#table(columns: 1, [中文])'
    const start = Buffer.byteLength('😀\n', 'utf8')
    const end = Buffer.byteLength(source, 'utf8')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })

    expect(convertSelectionLadderRangesResponse(workspace, {
      ranges: [{
        filePath: mainFilePath,
        start: { path: mainFilePath, offset: start, line: 1, column: 0 },
        end: { path: mainFilePath, offset: end, line: 1, column: end - start },
        selectAllScope: 'structure',
        clipboardText: '中文'
      }]
    })[0]).toMatchObject({
      start: { offset: source.indexOf('#table') },
      end: { offset: source.length },
      selectAllScope: 'structure',
      clipboardText: '中文'
    })
  })

  test('rejects an unknown select-all scope', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'A' }
    })
    expect(() => convertSelectionLadderRangesResponse(workspace, {
      ranges: [{
        filePath: mainFilePath,
        start: { path: mainFilePath, offset: 0, line: 0, column: 0 },
        end: { path: mainFilePath, offset: 1, line: 0, column: 1 },
        selectAllScope: 'guessed'
      }]
    })).toThrow('invalid selection ladder range')
  })
})
