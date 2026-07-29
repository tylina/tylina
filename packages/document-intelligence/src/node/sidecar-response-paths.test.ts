import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import {
  convertDocumentTargetResponse,
  expectWorkspaceValidation
} from './sidecar-response'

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

  test('accepts diagnostics for exact filesystem-backed workspace paths', () => {
    const mainFilePath = '/workspace/main.typ'
    const chapterPath = '/workspace/chapter.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath, chapterPath],
      files: { [mainFilePath]: '#include "chapter.typ"' }
    })

    expect(expectWorkspaceValidation(workspace, {
      workspaceValidation: {
        valid: false,
        error: 'compile failed',
        diagnostics: [{
          severity: 'error',
          message: 'unknown variable',
          hints: ['check the spelling'],
          range: {
            filePath: chapterPath,
            start: { offset: 4, line: 1, column: 1 },
            end: { offset: 11, line: 1, column: 8 }
          }
        }],
        diagnosticCount: 1
      }
    })).toEqual({
      valid: false,
      error: 'compile failed',
      diagnostics: [{
        severity: 'error',
        message: 'unknown variable',
        hints: ['check the spelling'],
        range: {
          filePath: chapterPath,
          start: { offset: 4, line: 1, column: 1 },
          end: { offset: 11, line: 1, column: 8 }
        }
      }],
      diagnosticCount: 1
    })
  })
})
