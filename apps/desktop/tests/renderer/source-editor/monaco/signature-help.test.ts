import { describe, expect, test } from 'vitest'

import * as languageFeatures from '../../../../../../packages/editor/src/source-editor/monaco/language-features'

const createMonacoSignatureHelp = (
  languageFeatures as {
    createMonacoSignatureHelp?: (args: { response: unknown }) => unknown
  }
).createMonacoSignatureHelp

describe('Monaco source editor signature help', () => {
  test('maps LSP signature help to Monaco signature help without inventing entries', () => {
    expect(createMonacoSignatureHelp).toBeTypeOf('function')

    expect(
      createMonacoSignatureHelp?.({
        response: {
          activeSignature: 0,
          activeParameter: 1,
          signatures: [
            {
              label: 'rect(width, height)',
              documentation: {
                kind: 'markdown',
                value: 'Draws a rectangle.'
              },
              activeParameter: 1,
              parameters: [
                {
                  label: 'width'
                },
                {
                  label: [12, 18],
                  documentation: 'Height of the rectangle.'
                }
              ]
            },
            {
              parameters: []
            }
          ]
        }
      })
    ).toEqual({
      value: {
        activeSignature: 0,
        activeParameter: 1,
        signatures: [
          {
            label: 'rect(width, height)',
            documentation: {
              value: 'Draws a rectangle.'
            },
            activeParameter: 1,
            parameters: [
              {
                label: 'width'
              },
              {
                label: [12, 18],
                documentation: {
                  value: 'Height of the rectangle.'
                }
              }
            ]
          }
        ]
      },
      dispose: expect.any(Function)
    })

    expect(createMonacoSignatureHelp?.({ response: null })).toBeNull()
    expect(
      createMonacoSignatureHelp?.({
        response: {
          signatures: []
        }
      })
    ).toBeNull()
  })
})
