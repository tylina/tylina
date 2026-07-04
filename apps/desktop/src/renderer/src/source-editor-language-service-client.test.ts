import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceTransport
} from './source-editor-language-service-client'
import {
  createSourceEditorTextDocumentChange,
  type SourceEditorLanguageServiceDiagnostic
} from './source-editor-language-service-bridge'
import { createSourceEditorDocument } from './source-editor-model'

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

  test('routes completion and hover requests to transport without inventing responses', async () => {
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
        return method === 'textDocument/completion'
          ? { items: [{ label: 'rect' }] }
          : { contents: 'hover result' }
      }
    }
    const client = createSourceEditorLanguageServiceClient({ transport })

    const completion = await client.requestCompletion({
      document,
      offset: 'A中😀'.length
    })
    const hover = await client.requestHover({
      document,
      offset: document.text.indexOf('rect')
    })

    expect(completion).toEqual({ items: [{ label: 'rect' }] })
    expect(hover).toEqual({ contents: 'hover result' })
    expect(requests).toEqual([
      {
        method: 'textDocument/completion',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: 4 }
        }
      },
      {
        method: 'textDocument/hover',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 1, character: 1 }
        }
      }
    ])
  })

  test('fails completion and hover requests when no request transport exists', async () => {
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
    await expect(client.requestHover({ document, offset: 1 })).rejects.toThrow(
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
