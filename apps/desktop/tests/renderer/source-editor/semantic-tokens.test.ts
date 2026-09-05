import { describe, expect, test } from 'vitest'

import {
  TINYMIST_SEMANTIC_TOKEN_MODIFIERS,
  TINYMIST_SEMANTIC_TOKEN_TYPES,
  applySemanticTokenDeltaResponse,
  captureSemanticTokensModelSnapshot,
  createMonacoSemanticTokens,
  isSemanticTokensModelSnapshotCurrent
} from '../../../../../packages/editor/src/source-editor/semantic-tokens'

describe('source editor semantic tokens', () => {
  test('uses the Tinymist semantic token legend order', () => {
    expect(TINYMIST_SEMANTIC_TOKEN_TYPES).toEqual([
      'comment',
      'string',
      'keyword',
      'operator',
      'number',
      'function',
      'decorator',
      'type',
      'namespace',
      'bool',
      'punct',
      'escape',
      'link',
      'raw',
      'label',
      'ref',
      'heading',
      'marker',
      'term',
      'delim',
      'pol',
      'error',
      'text'
    ])
    expect(TINYMIST_SEMANTIC_TOKEN_MODIFIERS).toEqual([
      'strong',
      'emph',
      'math',
      'readonly',
      'static',
      'defaultLibrary'
    ])
  })

  test('rejects a semantic-token response after its Monaco model is disposed', () => {
    let disposed = false
    let versionId = 1
    const model = {
      getValue: () => {
        if (disposed) throw new Error('Model is disposed')
        return '= Slide'
      },
      getVersionId: () => {
        if (disposed) throw new Error('Model is disposed')
        return versionId
      },
      isDisposed: () => disposed
    }

    const snapshot = captureSemanticTokensModelSnapshot(model)
    expect(snapshot).toEqual({ source: '= Slide', versionId: 1 })

    disposed = true
    expect(isSemanticTokensModelSnapshotCurrent(model, snapshot!)).toBe(false)

    disposed = false
    versionId = 2
    expect(isSemanticTokensModelSnapshotCurrent(model, snapshot!)).toBe(false)
  })

  test('maps LSP semantic tokens to Monaco Uint32Array tokens without inventing data', () => {
    const semanticTokens = createMonacoSemanticTokens({
      resultId: '42',
      data: [0, 0, 1, 2, 0, 0, 2, 3, 5, 1]
    })

    expect(semanticTokens?.resultId).toBe('42')
    expect(semanticTokens && 'data' in semanticTokens ? Array.from(semanticTokens.data) : []).toEqual([
      0, 0, 1, 2, 0, 0, 2, 3, 5, 1
    ])
    expect(createMonacoSemanticTokens(null)).toBeNull()
    expect(createMonacoSemanticTokens({ data: ['not-a-number'] })).toBeNull()
  })

  test('drops semantic tokens that Monaco cannot render for the current model', () => {
    const semanticTokens = createMonacoSemanticTokens(
      {
        resultId: 'filtered',
        data: [
          0, 0, 3, 2, 0,
          0, 2, 20, 5, 0,
          1, 0, 4, 6, 0
        ]
      },
      {
        source: 'abc def\nnext line\n'
      }
    )

    expect(semanticTokens?.resultId).toBeUndefined()
    expect(semanticTokens && 'data' in semanticTokens ? Array.from(semanticTokens.data) : []).toEqual([
      0, 0, 3, 2, 0,
      1, 0, 4, 6, 0
    ])
  })

  test('drops bare text semantic tokens so TextMate syntax scopes can style markup text', () => {
    const semanticTokens = createMonacoSemanticTokens(
      {
        resultId: 'bare-text-filtered',
        data: [
          0, 0, 2, 22, 0,
          0, 2, 3, 22, 1,
          0, 3, 2, 16, 0
        ]
      },
      {
        source: 'abcdefghi'
      }
    )

    expect(semanticTokens?.resultId).toBeUndefined()
    expect(semanticTokens && 'data' in semanticTokens ? Array.from(semanticTokens.data) : []).toEqual([
      0, 2, 3, 22, 1,
      0, 3, 2, 16, 0
    ])
  })

  test('maps LSP semantic token edits to Monaco Uint32Array edits without inventing data', () => {
    const semanticTokens = createMonacoSemanticTokens({
      resultId: '43',
      edits: [
        {
          start: 5,
          deleteCount: 2,
          data: [0, 1, 2, 3, 4]
        },
        {
          start: 10,
          deleteCount: 1
        }
      ]
    })

    expect(semanticTokens).toEqual({
      resultId: '43',
      edits: [
        {
          start: 5,
          deleteCount: 2,
          data: Uint32Array.from([0, 1, 2, 3, 4])
        },
        {
          start: 10,
          deleteCount: 1
        }
      ]
    })
    expect(createMonacoSemanticTokens({ edits: [{ start: -1, deleteCount: 0 }] })).toBeNull()
    expect(
      createMonacoSemanticTokens({ edits: [{ start: 0, deleteCount: 0, data: ['bad'] }] })
    ).toBeNull()
  })

  test('applies LSP semantic token delta edits to cached full token data', () => {
    expect(
      applySemanticTokenDeltaResponse({
        previousData: [0, 0, 1, 2, 0, 0, 2, 3, 5, 1],
        response: {
          resultId: 'next',
          edits: [
            {
              start: 5,
              deleteCount: 5,
              data: [0, 4, 2, 6, 0]
            }
          ]
        }
      })
    ).toEqual({
      resultId: 'next',
      data: [0, 0, 1, 2, 0, 0, 4, 2, 6, 0]
    })

    expect(
      applySemanticTokenDeltaResponse({
        previousData: [0, 0, 1, 2, 0],
        response: { edits: [{ start: 99, deleteCount: 0 }] }
      })
    ).toBeNull()

    expect(
      applySemanticTokenDeltaResponse({
        previousData: [0, 0, 1, 2, 0],
        response: {
          resultId: 'full-next',
          data: [0, 1, 2, 6, 0]
        }
      })
    ).toEqual({
      resultId: 'full-next',
      data: [0, 1, 2, 6, 0]
    })
  })
})
