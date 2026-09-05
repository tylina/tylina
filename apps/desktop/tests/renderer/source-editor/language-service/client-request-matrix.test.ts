import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceTransport
} from '../../../../../../packages/editor/src/source-editor/language-service/client'
import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'

describe('source editor language service request matrix', () => {
  test('routes completion, hover, definition, references, document symbols, selection ranges, rename, formatting, code action, and semantic tokens requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#rect()\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        if (method === 'textDocument/completion') {
          return { items: [{ label: 'rect' }] }
        }
        if (method === 'textDocument/codeAction') {
          return [{ title: 'Fix rect' }]
        }
        if (method === 'textDocument/definition') {
          return [
            {
              targetUri: 'untitled:///dep.typ',
              targetRange: {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 18 }
              },
              targetSelectionRange: {
                start: { line: 0, character: 5 },
                end: { line: 0, character: 10 }
              }
            }
          ]
        }
        if (method === 'textDocument/references') {
          return [
            {
              uri: 'untitled:///main.typ',
              range: {
                start: { line: 1, character: 1 },
                end: { line: 1, character: 5 }
              }
            }
          ]
        }
        if (method === 'textDocument/documentSymbol') {
          return [
            {
              name: '中文 Main',
              kind: 5,
              range: {
                start: { line: 2, character: 0 },
                end: { line: 2, character: 20 }
              },
              selectionRange: {
                start: { line: 2, character: 2 },
                end: { line: 2, character: 9 }
              }
            }
          ]
        }
        if (method === 'textDocument/selectionRange') {
          return [
            {
              range: {
                start: { line: 1, character: 1 },
                end: { line: 1, character: 5 }
              },
              parent: {
                range: {
                  start: { line: 1, character: 0 },
                  end: { line: 1, character: '#rect()'.length }
                }
              }
            }
          ]
        }
        if (method === 'textDocument/prepareRename') {
          return {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 5 }
            },
            placeholder: 'rect'
          }
        }
        if (method === 'textDocument/rename') {
          return {
            changes: {
              'untitled:///main.typ': [
                {
                  range: {
                    start: { line: 1, character: 1 },
                    end: { line: 1, character: 5 }
                  },
                  newText: 'box'
                }
              ]
            }
          }
        }
        if (method === 'textDocument/formatting') {
          return [
            {
              range: {
                start: { line: 1, character: 5 },
                end: { line: 1, character: 5 }
              },
              newText: ' '
            }
          ]
        }
        if (method === 'textDocument/rangeFormatting') {
          return [
            {
              range: {
                start: { line: 1, character: 1 },
                end: { line: 1, character: 5 }
              },
              newText: 'box'
            }
          ]
        }
        if (method === 'textDocument/semanticTokens/full') {
          return { data: [0, 0, 1, 2, 0] }
        }
        if (method === 'textDocument/semanticTokens/full/delta') {
          return {
            resultId: 'semantic-2',
            edits: [
              {
                start: 0,
                deleteCount: 0,
                data: [0, 1, 2, 3, 4]
              }
            ]
          }
        }
        return { contents: 'hover result' }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })

    const completion = await client.requestCompletion({
      document,
      offset: 'A中😀'.length,
      context: {
        triggerKind: 1
      }
    })
    const hover = await client.requestHover({
      document,
      offset: document.text.indexOf('rect')
    })
    const definition = await client.requestDefinition({
      document,
      offset: document.text.indexOf('rect')
    })
    const references = await client.requestReferences({
      document,
      offset: document.text.indexOf('rect'),
      includeDeclaration: true
    })
    const documentSymbols = await client.requestDocumentSymbols({ document })
    const selectionRanges = await client.requestSelectionRanges({
      document,
      offsets: [document.text.indexOf('rect')]
    })
    const prepareRename = await client.requestPrepareRename({
      document,
      offset: document.text.indexOf('rect')
    })
    const rename = await client.requestRename({
      document,
      offset: document.text.indexOf('rect'),
      newName: 'box'
    })
    const formattingOptions = {
      tabSize: 2,
      insertSpaces: true
    }
    const formatting = await client.requestFormatting({
      document,
      options: formattingOptions
    })
    const rangeFormatting = await client.requestRangeFormatting({
      document,
      range: {
        start: document.text.indexOf('rect'),
        end: document.text.indexOf('rect') + 'rect'.length
      },
      options: formattingOptions
    })
    client.publishDiagnostics({
      uri: document.uri,
      diagnostics: [
        {
          range: {
            start: { line: 1, character: 1 },
            end: { line: 1, character: 5 }
          },
          severity: 1,
          message: 'rect diagnostic'
        },
        {
          range: {
            start: { line: 0, character: 1 },
            end: { line: 0, character: 2 }
          },
          severity: 2,
          message: 'outside diagnostic'
        }
      ]
    })
    const codeActions = await client.requestCodeActions({
      document,
      range: {
        start: document.text.indexOf('rect'),
        end: document.text.indexOf('rect') + 'rect'.length
      },
      only: ['quickfix'],
      triggerKind: 1
    })
    const semanticTokens = await client.requestSemanticTokens({ document })
    const semanticTokenEdits = await client.requestSemanticTokensFullDelta({
      document,
      previousResultId: 'semantic-1'
    })

    expect(completion).toEqual({ items: [{ label: 'rect' }] })
    expect(hover).toEqual({ contents: 'hover result' })
    expect(definition).toEqual([
      {
        targetUri: 'untitled:///dep.typ',
        targetRange: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 18 }
        },
        targetSelectionRange: {
          start: { line: 0, character: 5 },
          end: { line: 0, character: 10 }
        }
      }
    ])
    expect(references).toEqual([
      {
        uri: 'untitled:///main.typ',
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 5 }
        }
      }
    ])
    expect(documentSymbols).toEqual([
      {
        name: '中文 Main',
        kind: 5,
        range: {
          start: { line: 2, character: 0 },
          end: { line: 2, character: 20 }
        },
        selectionRange: {
          start: { line: 2, character: 2 },
          end: { line: 2, character: 9 }
        }
      }
    ])
    expect(selectionRanges).toEqual([
      {
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 5 }
        },
        parent: {
          range: {
            start: { line: 1, character: 0 },
            end: { line: 1, character: '#rect()'.length }
          }
        }
      }
    ])
    expect(prepareRename).toEqual({
      range: {
        start: { line: 1, character: 1 },
        end: { line: 1, character: 5 }
      },
      placeholder: 'rect'
    })
    expect(rename).toEqual({
      changes: {
        'untitled:///main.typ': [
          {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 5 }
            },
            newText: 'box'
          }
        ]
      }
    })
    expect(formatting).toEqual([
      {
        range: {
          start: { line: 1, character: 5 },
          end: { line: 1, character: 5 }
        },
        newText: ' '
      }
    ])
    expect(rangeFormatting).toEqual([
      {
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 5 }
        },
        newText: 'box'
      }
    ])
    expect(codeActions).toEqual([{ title: 'Fix rect' }])
    expect(semanticTokens).toEqual({ data: [0, 0, 1, 2, 0] })
    expect(semanticTokenEdits).toEqual({
      resultId: 'semantic-2',
      edits: [
        {
          start: 0,
          deleteCount: 0,
          data: [0, 1, 2, 3, 4]
        }
      ]
    })
    expect(requests).toEqual([
      {
        method: 'textDocument/completion',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: 4 },
          context: {
            triggerKind: 1
          }
        }
      },
      {
        method: 'textDocument/hover',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 }
        }
      },
      {
        method: 'textDocument/definition',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 }
        }
      },
      {
        method: 'textDocument/references',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 },
          context: {
            includeDeclaration: true
          }
        }
      },
      {
        method: 'textDocument/documentSymbol',
        params: {
          textDocument: { uri: 'untitled:///main.typ' }
        }
      },
      {
        method: 'textDocument/selectionRange',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          positions: [{ line: 1, character: 1 }]
        }
      },
      {
        method: 'textDocument/prepareRename',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 }
        }
      },
      {
        method: 'textDocument/rename',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 },
          newName: 'box'
        }
      },
      {
        method: 'textDocument/formatting',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          options: formattingOptions
        }
      },
      {
        method: 'textDocument/rangeFormatting',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          range: {
            start: { line: 1, character: 1 },
            end: { line: 1, character: 5 }
          },
          options: formattingOptions
        }
      },
      {
        method: 'textDocument/codeAction',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          range: {
            start: { line: 1, character: 1 },
            end: { line: 1, character: 5 }
          },
          context: {
            diagnostics: [
              {
                range: {
                  start: { line: 1, character: 1 },
                  end: { line: 1, character: 5 }
                },
                severity: 1,
                message: 'rect diagnostic'
              }
            ],
            only: ['quickfix'],
            triggerKind: 1
          }
        }
      },
      {
        method: 'textDocument/semanticTokens/full',
        params: {
          textDocument: { uri: 'untitled:///main.typ' }
        }
      },
      {
        method: 'textDocument/semanticTokens/full/delta',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          previousResultId: 'semantic-1'
        }
      }
    ])
  })

  test('routes workspace symbols through the LSP workspace/symbol request', async () => {
    const request = vi.fn(async () => [{ name: 'kbd', kind: 13 }])
    const client = createSourceEditorLanguageServiceClient({
      transport: { notify() {}, request }
    })

    await expect(client.requestWorkspaceSymbols({ query: '' })).resolves.toEqual([
      { name: 'kbd', kind: 13 }
    ])
    expect(request).toHaveBeenCalledWith('workspace/symbol', { query: '' })
  })

  test('routes completion item resolve requests to transport without changing the LSP item', async () => {
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return {
          ...(params as Record<string, unknown>),
          detail: 'resolved detail'
        }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const item = {
      label: 'alpha',
      data: {
        requestId: 'completion-1'
      }
    }

    await expect(client.requestCompletionItemResolve({ item })).resolves.toEqual({
      label: 'alpha',
      data: {
        requestId: 'completion-1'
      },
      detail: 'resolved detail'
    })

    expect(requests).toEqual([
      {
        method: 'completionItem/resolve',
        params: item
      }
    ])
  })

  test('fails completion, hover, signature help, document highlights, document links, folding ranges, document colors, color presentations, inlay hints, definition, references, document symbols, selection ranges, rename, formatting, code action, and semantic tokens requests when no request transport exists', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect()\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const client = createSourceEditorLanguageServiceClient({
      transport: {
        notify() {}
      }
    })

    await expect(client.requestCompletion({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(
      client.requestCompletionItemResolve({ item: { label: 'rect' } })
    ).rejects.toThrow('does not support request/response')
    await expect(client.requestHover({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestSignatureHelp({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestDocumentHighlights({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestDocumentLinks({ document })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestFoldingRanges({ document })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestDocumentColors({ document })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(
      client.requestColorPresentations({
        document,
        color: { red: 1, green: 0, blue: 0, alpha: 1 },
        range: { start: 0, end: 7 }
      })
    ).rejects.toThrow('does not support request/response')
    await expect(
      client.requestInlayHints({ document, range: { start: 0, end: document.text.length } })
    ).rejects.toThrow('does not support request/response')
    await expect(client.requestInlayHintResolve({ hint: { label: 'x:' } })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestDefinition({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestReferences({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestDocumentSymbols({ document })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(
      client.requestSelectionRanges({ document, offsets: [1] })
    ).rejects.toThrow('does not support request/response')
    await expect(client.requestPrepareRename({ document, offset: 1 })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(
      client.requestRename({ document, offset: 1, newName: 'box' })
    ).rejects.toThrow('does not support request/response')
    await expect(
      client.requestFormatting({
        document,
        options: {
          tabSize: 2,
          insertSpaces: true
        }
      })
    ).rejects.toThrow('does not support request/response')
    await expect(
      client.requestRangeFormatting({
        document,
        range: { start: 1, end: 5 },
        options: {
          tabSize: 2,
          insertSpaces: true
        }
      })
    ).rejects.toThrow('does not support request/response')
    await expect(
      client.requestCodeActions({ document, range: { start: 1, end: 5 } })
    ).rejects.toThrow('does not support request/response')
    await expect(client.requestCodeActionResolve({ action: { title: 'Fix' } })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(client.requestSemanticTokens({ document })).rejects.toThrow(
      'does not support request/response'
    )
    await expect(
      client.requestSemanticTokensFullDelta({ document, previousResultId: 'semantic-1' })
    ).rejects.toThrow('does not support request/response')
    await expect(
      client.requestFileSystemChange({
        params: {
          inserts: [],
          removes: [],
          isSync: false
        }
      })
    ).rejects.toThrow('does not support request/response')
    await expect(client.executeCommand({ command: 'tinymist.pinMain' })).rejects.toThrow(
      'does not support request/response'
    )
  })
})
