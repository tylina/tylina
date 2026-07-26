import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { convertDocumentTargetResponse } from './sidecar-response'

describe('Tinymist sidecar response paths', () => {
  test('accepts the exact canonical Draft path returned by the provider', () => {
    const mainFilePath = '/drafts/20260719-231208/main.typ'
    const source = '= Draft'
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260719-231208',
      mainFilePath,
      files: { [mainFilePath]: source }
    })

    expect(convertDocumentTargetResponse(workspace, {
      target: {
        kind: 'text',
        range: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: 3, offset: 3 },
          end: { path: mainFilePath, line: 0, column: 3, offset: 3 }
        }
      }
    })).toEqual({
      kind: 'text',
      range: {
        filePath: mainFilePath,
        start: { path: mainFilePath, line: 0, column: 3, offset: 3 },
        end: { path: mainFilePath, line: 0, column: 3, offset: 3 }
      }
    })
  })

  test('accepts the exact Windows workspace path returned by the provider', () => {
    const mainFilePath = 'C:\\Users\\example\\project\\main.typ'
    const workspace = createWorkspaceState({
      rootPath: 'C:\\Users\\example\\project',
      mainFilePath,
      files: { [mainFilePath]: '= Main' }
    })

    expect(convertDocumentTargetResponse(workspace, {
      target: {
        kind: 'text',
        range: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: 2, offset: 2 },
          end: { path: mainFilePath, line: 0, column: 2, offset: 2 }
        }
      }
    })?.range.filePath).toBe(mainFilePath)
  })
})
