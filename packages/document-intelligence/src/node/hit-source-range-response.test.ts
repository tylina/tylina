import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { convertHitSourceRangeResponse } from '../protocol/hit-source-range-response'

describe('rendered hit source range response', () => {
  test('converts a workspace hit from UTF-8 offsets', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '中x\n' }
    })

    expect(convertHitSourceRangeResponse(workspace, {
      range: {
        filePath: mainFilePath,
        start: { path: mainFilePath, offset: 3, line: 0, column: 3 },
        end: { path: mainFilePath, offset: 4, line: 0, column: 4 }
      }
    })).toEqual({
      filePath: mainFilePath,
      start: { path: mainFilePath, offset: 1, line: 0, column: 1 },
      end: { path: mainFilePath, offset: 2, line: 0, column: 2 }
    })
  })

  test('treats a package-internal span as a conservative hit miss', () => {
    const mainFilePath = '/workspace/main.typ'
    const packageFilePath =
      '/cache/typst/packages/preview/mitex/0.2.7/mitex.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '#mitex(`x`)\n' }
    })

    expect(convertHitSourceRangeResponse(workspace, {
      range: {
        filePath: packageFilePath,
        start: { path: packageFilePath, offset: 10, line: 1, column: 2 },
        end: { path: packageFilePath, offset: 11, line: 1, column: 3 }
      }
    })).toBeNull()
  })
})
