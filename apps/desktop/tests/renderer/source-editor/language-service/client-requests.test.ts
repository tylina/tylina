import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceTransport
} from '../../../../../../packages/editor/src/source-editor/language-service/client'
import type { SourceEditorFileSystemChangeParams } from '../../../../../../packages/editor/src/source-editor/language-service/bridge'
import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'

describe('source editor language service request routing', () => {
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
      args: ['/Users/example/workspace/paper/main.typ']
    })

    expect(result).toBeNull()
    expect(requests).toEqual([
      {
        method: 'workspace/executeCommand',
        params: {
          command: 'tinymist.pinMain',
          arguments: ['/Users/example/workspace/paper/main.typ']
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
})
