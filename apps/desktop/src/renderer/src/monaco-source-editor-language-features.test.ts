import { describe, expect, test } from 'vitest'

import {
  createMonacoCompletionList,
  createMonacoHover
} from './monaco-source-editor-language-features'

describe('Monaco source editor language features', () => {
  test('maps LSP completion lists to Monaco suggestions without inventing items', () => {
    const range = {
      startLineNumber: 2,
      startColumn: 2,
      endLineNumber: 2,
      endColumn: 6
    }

    expect(
      createMonacoCompletionList({
        response: {
          items: [
            {
              label: 'rect',
              kind: 3,
              detail: 'function',
              documentation: {
                kind: 'markdown',
                value: '**rect**'
              },
              insertText: 'rect($0)',
              sortText: '001'
            }
          ]
        },
        range,
        completionItemKinds: {
          class: 12,
          file: 7,
          function: 2,
          keyword: 5,
          method: 3,
          module: 9,
          property: 10,
          reference: 8,
          snippet: 6,
          text: 1,
          value: 11,
          variable: 4
        }
      })
    ).toEqual({
      suggestions: [
        {
          label: 'rect',
          kind: 2,
          insertText: 'rect($0)',
          range,
          detail: 'function',
          documentation: {
            value: '**rect**'
          },
          sortText: '001'
        }
      ]
    })
  })

  test('maps LSP hover content to Monaco markdown strings', () => {
    expect(
      createMonacoHover({
        response: {
          contents: [
            'plain hover',
            {
              kind: 'markdown',
              value: '`rect` hover'
            }
          ]
        },
        range: undefined
      })
    ).toEqual({
      contents: [
        { value: 'plain hover' },
        { value: '`rect` hover' }
      ]
    })

    expect(createMonacoHover({ response: null, range: undefined })).toBeNull()
  })
})
