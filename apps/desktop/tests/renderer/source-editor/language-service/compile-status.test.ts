import { describe, expect, test } from 'vitest'

import { parseTinymistCompileStatusNotification } from '../../../../../../packages/editor/src/source-editor/language-service/compile-status'

describe('Tinymist compile status notification', () => {
  test('keeps the real compiled-document word metrics', () => {
    expect(parseTinymistCompileStatusNotification({
      method: 'tinymist/compileStatus',
      params: {
        status: 'compileSuccess',
        path: '/workspace/main.typ',
        pageCount: 2,
        wordsCount: {
          words: 13,
          chars: 21,
          spaces: 5,
          cjkChars: 7
        }
      }
    })).toEqual({
      status: 'compileSuccess',
      path: '/workspace/main.typ',
      pageCount: 2,
      wordsCount: {
        words: 13,
        chars: 21,
        spaces: 5,
        cjkChars: 7
      }
    })
  })

  test('rejects unrelated or malformed notifications', () => {
    expect(parseTinymistCompileStatusNotification({
      method: 'textDocument/publishDiagnostics',
      params: {}
    })).toBeNull()
    expect(parseTinymistCompileStatusNotification({
      method: 'tinymist/compileStatus',
      params: { status: 'done' }
    })).toBeNull()
  })
})
