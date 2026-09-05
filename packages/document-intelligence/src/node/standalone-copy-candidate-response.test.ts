import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { convertStandaloneCopyCandidateResponse } from '../protocol/standalone-copy-candidate-response'

const mainFilePath = '/workspace/main.typ'

describe('standalone copy candidate sidecar response', () => {
  test('converts provider byte offsets and preserves semantic clipboard text', () => {
    const source = '😀\n#table([中文], [text])'
    const byteStart = Buffer.byteLength('😀\n', 'utf8')
    const byteEnd = Buffer.byteLength(source, 'utf8')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })

    expect(convertStandaloneCopyCandidateResponse(workspace, {
      standaloneCopyCandidate: {
        filePath: mainFilePath,
        start: { path: mainFilePath, offset: byteStart, line: 1, column: 0 },
        end: {
          path: mainFilePath,
          offset: byteEnd,
          line: 1,
          column: byteEnd - byteStart
        },
        clipboardText: '中文\ttext'
      }
    })).toMatchObject({
      filePath: mainFilePath,
      start: { offset: source.indexOf('#table') },
      end: { offset: source.length },
      clipboardText: '中文\ttext'
    })
  })

  test('accepts no candidate and rejects malformed metadata', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'Text' }
    })
    expect(convertStandaloneCopyCandidateResponse(workspace, {
      standaloneCopyCandidate: null
    })).toBeNull()
    expect(() => convertStandaloneCopyCandidateResponse(workspace, {
      standaloneCopyCandidate: { clipboardText: 3 }
    })).toThrow('invalid standalone copy candidate')
  })
})
