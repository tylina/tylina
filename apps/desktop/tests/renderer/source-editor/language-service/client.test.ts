import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceTransport
} from '../../../../../../packages/editor/src/source-editor/language-service/client'
import {
  createSourceEditorTextDocumentChange,
  type SourceEditorLanguageServiceDiagnostic
} from '../../../../../../packages/editor/src/source-editor/language-service/bridge'
import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'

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

    expect(client.publishDiagnostics({ uri: 'untitled:/main.typ', diagnostics })).toEqual([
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

test('file rename assistance preserves provider edits and cancellation without mutating open documents', async () => {
  const files = [{ oldUri: 'file:///workspace/%E4%B8%AD%E6%96%87%20%23.typ', newUri: 'file:///workspace/new.typ' }]
  const receipt = { documentChanges: [{ textDocument: { uri: 'file:///workspace/main.typ', version: 4 },
    edits: [{ range: { start: { line: 0, character: 10 }, end: { line: 0, character: 18 } }, newText: 'new.typ' }] }] }
  const controller = new AbortController()
  const calls: unknown[] = []
  const client = createSourceEditorLanguageServiceClient({ transport: {
    notify() { throw new Error('Rename planning must not mutate documents') },
    async request(method, params, signal) { calls.push({ method, params, signal }); return receipt }
  } })
  const before = client.getState()
  expect(await client.requestWillRenameFiles({ files, signal: controller.signal })).toBe(receipt)
  expect(client.getState()).toBe(before)
  expect(calls).toEqual([{ method: 'workspace/willRenameFiles', params: { files }, signal: controller.signal }])
  const reason = new Error('Workspace changed')
  controller.abort(reason)
  await expect(client.requestWillRenameFiles({ files, signal: controller.signal })).rejects.toBe(reason)
  expect(calls).toHaveLength(1)
})
