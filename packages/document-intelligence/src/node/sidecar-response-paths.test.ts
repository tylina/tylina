import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import {
  convertDocumentHitTargetResponse,
  convertDocumentTargetResponse,
  expectWorkspaceValidation as expectProtocolValidation
} from '../protocol/sidecar-response'

import { ownsDiskPath } from './workspace-path-ownership'

const expectWorkspaceValidation: typeof expectProtocolValidation = (workspace, response) =>
  expectProtocolValidation(workspace, response, ownsDiskPath)

describe('Tinymist sidecar response paths' , () => {
  test('converts both rendered owner and semantic target from UTF-8 offsets', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '中A' }
    })
    const position = (offset: number) => ({
      path: mainFilePath,
      line: 0,
      column: offset,
      offset
    })

    expect(convertDocumentHitTargetResponse(workspace, {
      documentHitTarget: {
        hitRange: {
          filePath: mainFilePath,
          start: position(0),
          end: position(3)
        },
        target: {
          kind: 'text',
          range: {
            filePath: mainFilePath,
            start: position(3),
            end: position(3)
          }
        }
      }
    })).toMatchObject({
      hitRange: {
        start: { offset: 0 },
        end: { offset: 1 }
      },
      target: {
        kind: 'text',
        range: {
          start: { offset: 1 },
          end: { offset: 1 }
        }
      }
    })
  })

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
        },
        textEditRange: {
          filePath: mainFilePath,
          start: { path: mainFilePath, line: 0, column: 2, offset: 2 },
          end: { path: mainFilePath, line: 0, column: 7, offset: 7 }
        },
        placeholderAnchor: true
      }
    })).toEqual({
      kind: 'text',
      range: {
        filePath: mainFilePath,
        start: { path: mainFilePath, line: 0, column: 3, offset: 3 },
        end: { path: mainFilePath, line: 0, column: 3, offset: 3 }
      },
      textEditRange: {
        filePath: mainFilePath,
        start: { path: mainFilePath, line: 0, column: 2, offset: 2 },
        end: { path: mainFilePath, line: 0, column: 7, offset: 7 }
      },
      placeholderAnchor: true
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

  test('accepts diagnostics for filesystem sources omitted from provider overlays', () => {
    const mainFilePath = '/workspace/main.typ'
    const chapterPath = '/workspace/chapter.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      rootAccess: 'filesystem',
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

  test('rejects diagnostic paths outside a filesystem workspace root', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      rootAccess: 'filesystem',
      files: { [mainFilePath]: '= Main' }
    })

    expect(() => expectWorkspaceValidation(workspace, {
      workspaceValidation: {
        valid: false,
        diagnostics: [{
          severity: 'error',
          message: 'outside workspace',
          range: {
            filePath: '/workspace-sibling/chapter.typ',
            start: { offset: 0, line: 0, column: 0 },
            end: { offset: 1, line: 0, column: 1 }
          }
        }]
      }
    })).toThrow('Tinymist sidecar returned an invalid diagnostic source range')
  })

  test('accepts a disk-only diagnostic path with Windows path semantics', () => {
    const rootPath = 'C:\\Users\\example\\project'
    const mainFilePath = `${rootPath}\\main.typ`
    const chapterPath = `${rootPath}\\chapter.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      files: { [mainFilePath]: '#include "chapter.typ"' }
    })

    expect(expectWorkspaceValidation(workspace, {
      workspaceValidation: {
        valid: true,
        diagnostics: [{
          severity: 'warning',
          message: 'label is not attached',
          range: {
            filePath: chapterPath,
            start: { offset: 0, line: 0, column: 0 },
            end: { offset: 8, line: 0, column: 8 }
          }
        }]
      }
    }).diagnostics?.[0].range?.filePath).toBe(chapterPath)
  })
})
