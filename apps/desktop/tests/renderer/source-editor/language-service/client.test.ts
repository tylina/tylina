import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceTransport
} from '../../../../src/renderer/src/source-editor/language-service/client'
import {
  createSourceEditorTextDocumentChange,
  type SourceEditorFileSystemChangeParams,
  type SourceEditorLanguageServiceDiagnostic
} from '../../../../src/renderer/src/source-editor/language-service/bridge'
import { createSourceEditorDocument } from '../../../../src/renderer/src/source-editor/model'

describe('source editor language service client', () => {
  test('forwards source document lifecycle notifications through the LSP transport', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= 旧标题\n'
      }
    })
    const opened = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const changed = {
      ...opened,
      version: opened.version + 1,
      text: '= 新标题\n'
    }
    const notifications: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify(method, params) {
        notifications.push({ method, params })
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })

    await client.syncDocument({ document: opened })
    await client.syncDocument({
      document: changed,
      contentChanges: [
        createSourceEditorTextDocumentChange({
          textBefore: opened.text,
          range: { start: '= '.length, end: '= 旧'.length },
          text: '新'
        })
      ]
    })
    await client.closeDocument({ document: changed })

    expect(notifications).toEqual([
      {
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ',
            languageId: 'typst',
            version: 1,
            text: '= 旧标题\n'
          }
        }
      },
      {
        method: 'textDocument/didChange',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ',
            version: 2
          },
          contentChanges: [
            {
              range: {
                start: { line: 0, character: 2 },
                end: { line: 0, character: 3 }
              },
              rangeLength: '旧'.length,
              text: '新'
            }
          ]
        }
      },
      {
        method: 'textDocument/didClose',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ'
          }
        }
      }
    ])
    expect(client.getState()).toEqual({ openDocuments: {} })
  })

  test('routes Tinymist file system change requests to transport without inventing responses', async () => {
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return undefined
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const params: SourceEditorFileSystemChangeParams = {
      inserts: [
        {
          uri: 'untitled:///images/logo.svg',
          content: {
            type: 'ok',
            content: 'PHN2ZyAvPg=='
          }
        },
        {
          uri: 'untitled:///missing.png',
          content: {
            type: 'err',
            error: 'resource content unavailable'
          }
        }
      ],
      removes: ['untitled:///old.png'],
      isSync: false
    }

    const result = await client.requestFileSystemChange({ params })

    expect(result).toBeUndefined()
    expect(requests).toEqual([
      {
        method: 'tinymist/fsChange',
        params
      }
    ])
  })

  test('routes Tinymist executeCommand requests to transport without inventing responses', async () => {
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return null
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })

    const result = await client.executeCommand({
      command: 'tinymist.pinMain',
      args: ['/Users/orangex4/workspace/paper/main.typ']
    })

    expect(result).toBeNull()
    expect(requests).toEqual([
      {
        method: 'workspace/executeCommand',
        params: {
          command: 'tinymist.pinMain',
          arguments: ['/Users/orangex4/workspace/paper/main.typ']
        }
      }
    ])
  })

  test('routes signature help requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect(width: 10pt)\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return {
          activeSignature: 0,
          activeParameter: 0,
          signatures: [
            {
              label: 'rect(width, height)',
              parameters: [{ label: 'width' }, { label: 'height' }]
            }
          ]
        }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestSignatureHelp = (
      client as typeof client & {
        requestSignatureHelp?: (args: {
          document: typeof document
          offset: number
        }) => Promise<unknown>
      }
    ).requestSignatureHelp

    expect(requestSignatureHelp).toBeTypeOf('function')

    const signatureHelp = await requestSignatureHelp?.({
      document,
      offset: '#rect('.length
    })

    expect(signatureHelp).toEqual({
      activeSignature: 0,
      activeParameter: 0,
      signatures: [
        {
          label: 'rect(width, height)',
          parameters: [{ label: 'width' }, { label: 'height' }]
        }
      ]
    })
    expect(requests).toEqual([
      {
        method: 'textDocument/signatureHelp',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: '#rect('.length }
        }
      }
    ])
  })

  test('routes document highlight requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let alpha = 1\n#alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return [
          {
            range: {
              start: { line: 0, character: 5 },
              end: { line: 0, character: 10 }
            },
            kind: 3
          },
          {
            range: {
              start: { line: 1, character: 1 },
              end: { line: 1, character: 6 }
            },
            kind: 2
          }
        ]
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestDocumentHighlights = (
      client as typeof client & {
        requestDocumentHighlights?: (args: {
          document: typeof document
          offset: number
        }) => Promise<unknown>
      }
    ).requestDocumentHighlights

    expect(requestDocumentHighlights).toBeTypeOf('function')

    const highlights = await requestDocumentHighlights?.({
      document,
      offset: '#let alpha'.length
    })

    expect(highlights).toEqual([
      {
        range: {
          start: { line: 0, character: 5 },
          end: { line: 0, character: 10 }
        },
        kind: 3
      },
      {
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 6 }
        },
        kind: 2
      }
    ])
    expect(requests).toEqual([
      {
        method: 'textDocument/documentHighlight',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: '#let alpha'.length }
        }
      }
    ])
  })

  test('routes document link requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": alpha\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return [
          {
            range: {
              start: { line: 0, character: '#import '.length },
              end: { line: 0, character: '#import "dep.typ"'.length }
            },
            target: 'untitled:///dep.typ'
          }
        ]
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestDocumentLinks = (
      client as typeof client & {
        requestDocumentLinks?: (args: { document: Pick<typeof document, 'uri'> }) => Promise<unknown>
      }
    ).requestDocumentLinks

    expect(requestDocumentLinks).toBeTypeOf('function')

    const links = await requestDocumentLinks?.({ document })

    expect(links).toEqual([
      {
        range: {
          start: { line: 0, character: '#import '.length },
          end: { line: 0, character: '#import "dep.typ"'.length }
        },
        target: 'untitled:///dep.typ'
      }
    ])
    expect(requests).toEqual([
      {
        method: 'textDocument/documentLink',
        params: {
          textDocument: { uri: 'untitled:///main.typ' }
        }
      }
    ])
  })

  test('routes folding range requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Heading\n#let block = {\n  1\n}\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return [
          {
            startLine: 0,
            endLine: 3
          }
        ]
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestFoldingRanges = (
      client as typeof client & {
        requestFoldingRanges?: (args: { document: Pick<typeof document, 'uri'> }) => Promise<unknown>
      }
    ).requestFoldingRanges

    expect(requestFoldingRanges).toBeTypeOf('function')

    const ranges = await requestFoldingRanges?.({ document })

    expect(ranges).toEqual([
      {
        startLine: 0,
        endLine: 3
      }
    ])
    expect(requests).toEqual([
      {
        method: 'textDocument/foldingRange',
        params: {
          textDocument: { uri: 'untitled:///main.typ' }
        }
      }
    ])
  })

  test('routes document color and color presentation requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect(fill: rgb("#336699"))\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        if (method === 'textDocument/documentColor') {
          return [
            {
              range: {
                start: { line: 0, character: '#rect(fill: '.length },
                end: { line: 0, character: '#rect(fill: rgb("#336699")'.length }
              },
              color: {
                red: 0.2,
                green: 0.4,
                blue: 0.6,
                alpha: 1
              }
            }
          ]
        }
        return [
          {
            label: 'rgb("#336699")'
          }
        ]
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestDocumentColors = (
      client as typeof client & {
        requestDocumentColors?: (args: { document: Pick<typeof document, 'uri'> }) => Promise<unknown>
      }
    ).requestDocumentColors
    const requestColorPresentations = (
      client as typeof client & {
        requestColorPresentations?: (args: {
          document: typeof document
          color: { red: number; green: number; blue: number; alpha: number }
          range: { start: number; end: number }
        }) => Promise<unknown>
      }
    ).requestColorPresentations

    expect(requestDocumentColors).toBeTypeOf('function')
    expect(requestColorPresentations).toBeTypeOf('function')

    const colors = await requestDocumentColors?.({ document })
    const presentations = await requestColorPresentations?.({
      document,
      color: {
        red: 0.2,
        green: 0.4,
        blue: 0.6,
        alpha: 1
      },
      range: {
        start: '#rect(fill: '.length,
        end: '#rect(fill: rgb("#336699")'.length
      }
    })

    expect(colors).toEqual([
      {
        range: {
          start: { line: 0, character: '#rect(fill: '.length },
          end: { line: 0, character: '#rect(fill: rgb("#336699")'.length }
        },
        color: {
          red: 0.2,
          green: 0.4,
          blue: 0.6,
          alpha: 1
        }
      }
    ])
    expect(presentations).toEqual([
      {
        label: 'rgb("#336699")'
      }
    ])
    expect(requests).toEqual([
      {
        method: 'textDocument/documentColor',
        params: {
          textDocument: { uri: 'untitled:///main.typ' }
        }
      },
      {
        method: 'textDocument/colorPresentation',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          color: {
            red: 0.2,
            green: 0.4,
            blue: 0.6,
            alpha: 1
          },
          range: {
            start: { line: 0, character: '#rect(fill: '.length },
            end: { line: 0, character: '#rect(fill: rgb("#336699")'.length }
          }
        }
      }
    ])
  })

  test('routes inlay hint requests to transport without inventing responses', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let f(x, y) = x + y\n#f(1, 2)\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return [
          {
            position: { line: 1, character: 3 },
            label: 'x:',
            kind: 2,
            paddingRight: true
          }
        ]
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const requestInlayHints = (
      client as typeof client & {
        requestInlayHints?: (args: {
          document: typeof document
          range: { start: number; end: number }
        }) => Promise<unknown>
      }
    ).requestInlayHints

    expect(requestInlayHints).toBeTypeOf('function')

    const hints = await requestInlayHints?.({
      document,
      range: {
        start: '#let f(x, y) = x + y\n'.length,
        end: document.text.length
      }
    })

    expect(hints).toEqual([
      {
        position: { line: 1, character: 3 },
        label: 'x:',
        kind: 2,
        paddingRight: true
      }
    ])
    expect(requests).toEqual([
      {
        method: 'textDocument/inlayHint',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          range: {
            start: { line: 1, character: 0 },
            end: { line: 2, character: 0 }
          }
        }
      }
    ])
  })

  test('routes inlay hint resolve requests to transport without changing the LSP hint', async () => {
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return {
          ...(params as Record<string, unknown>),
          tooltip: 'resolved inlay hint'
        }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const hint = {
      position: { line: 1, character: 3 },
      label: 'x:',
      data: {
        requestId: 'inlay-1'
      }
    }

    await expect(client.requestInlayHintResolve({ hint })).resolves.toEqual({
      position: { line: 1, character: 3 },
      label: 'x:',
      data: {
        requestId: 'inlay-1'
      },
      tooltip: 'resolved inlay hint'
    })

    expect(requests).toEqual([
      {
        method: 'inlayHint/resolve',
        params: hint
      }
    ])
  })

  test('routes code action resolve requests to transport without changing the LSP action', async () => {
    const requests: Array<{ method: string; params: unknown }> = []
    const transport: SourceEditorLanguageServiceTransport = {
      notify() {},
      async request(method, params) {
        requests.push({ method, params })
        return {
          ...(params as Record<string, unknown>),
          edit: {
            changes: {}
          }
        }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })
    const action = {
      title: 'Resolve later',
      data: {
        requestId: 'code-action-1'
      }
    }

    await expect(client.requestCodeActionResolve({ action })).resolves.toEqual({
      title: 'Resolve later',
      data: {
        requestId: 'code-action-1'
      },
      edit: {
        changes: {}
      }
    })

    expect(requests).toEqual([
      {
        method: 'codeAction/resolve',
        params: action
      }
    ])
  })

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

  test('maps published diagnostics to source markers only for synced documents', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const client = createSourceEditorLanguageServiceClient({
      transport: {
        notify() {}
      }
    })
    const diagnostics: SourceEditorLanguageServiceDiagnostic[] = [
      {
        range: {
          start: { line: 0, character: 1 },
          end: { line: 0, character: 4 }
        },
        severity: 1,
        message: 'Tinymist diagnostic',
        source: 'tinymist'
      }
    ]

    await client.syncDocument({ document })

    expect(client.publishDiagnostics({ uri: document.uri, diagnostics })).toEqual([
      {
        uri: 'untitled:///main.typ',
        sourceSelection: {
          start: 'A'.length,
          end: 'A中😀'.length
        },
        severity: 'error',
        message: 'Tinymist diagnostic',
        source: 'tinymist'
      }
    ])
    expect(
      client.publishDiagnostics({
        uri: 'untitled:///missing.typ',
        diagnostics
      })
    ).toEqual([])
    expect(client.getState().diagnostics?.['untitled:///missing.typ']).toEqual(diagnostics)
  })
})
