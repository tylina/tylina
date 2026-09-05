import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  findWorkspaceTextMatches,
  moveDocumentFindIndex
} from '../../../../../packages/editor/src/document/find/model'

describe('Document find model', () => {
  test('finds Chinese and case-insensitive text in the allowed canonical files', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': '中文 Tylina 中文 tylina',
        '/workspace/hidden.typ': 'Tylina'
      }
    })

    expect(findWorkspaceTextMatches({
      workspace,
      filePaths: ['/workspace/main.typ'],
      query: '中文',
      matchCase: false
    })).toEqual([
      { filePath: '/workspace/main.typ', startOffset: 0, endOffset: 2 },
      { filePath: '/workspace/main.typ', startOffset: 10, endOffset: 12 }
    ])
    expect(findWorkspaceTextMatches({
      workspace,
      filePaths: ['/workspace/main.typ'],
      query: 'TYLINA',
      matchCase: false
    })).toHaveLength(2)
    expect(findWorkspaceTextMatches({
      workspace,
      filePaths: ['/workspace/main.typ'],
      query: 'TYLINA',
      matchCase: true
    })).toHaveLength(0)
  })

  test('wraps next and previous match navigation', () => {
    expect(moveDocumentFindIndex({ current: 2, count: 3, direction: 'next' })).toBe(0)
    expect(moveDocumentFindIndex({ current: 0, count: 3, direction: 'previous' })).toBe(2)
  })
})
