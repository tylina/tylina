import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type {
  SourceEditorLanguageServiceApi,
  SourceEditorLanguageServiceServerNotification
} from '../../shared/source-editor-language-service'
import { createSourceEditorTextDocumentChange } from './source-editor-language-service-bridge'
import { createSourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import { createSourceEditorDocument } from './source-editor-model'

describe('source editor language service session', () => {
  test('initializes once before syncing source editor documents through IPC', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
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
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({
      workspace,
      document: opened
    })
    await session.syncDocument({
      workspace,
      document: changed,
      contentChanges: [
        createSourceEditorTextDocumentChange({
          textBefore: opened.text,
          range: { start: '= '.length, end: '= 旧'.length },
          text: '新'
        })
      ]
    })

    expect(api.request).toHaveBeenCalledTimes(1)
    expect(api.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'initialize'
      })
    )
    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'textDocument/didChange'
    ])
  })

  test('routes server diagnostics through the session client into source markers', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': 'A中😀B\n#let value = 1\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const onDiagnosticMarkers = vi.fn()
    const session = createSourceEditorLanguageServiceSession({
      api,
      onDiagnosticMarkers
    })

    await session.syncDocument({ workspace, document })

    emitNotification(api, {
      method: 'textDocument/publishDiagnostics',
      params: {
        uri: document.uri,
        diagnostics: [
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
      }
    })

    expect(onDiagnosticMarkers).toHaveBeenCalledWith([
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

    session.dispose()
    expect(api.onNotification).toHaveBeenCalledTimes(1)
  })
})

type TestLanguageServiceApi = SourceEditorLanguageServiceApi & {
  _notificationHandlers: Array<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  >
}

function createLanguageServiceApi(): TestLanguageServiceApi {
  const notificationHandlers: Array<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  > = []

  return {
    request: vi.fn<SourceEditorLanguageServiceApi['request']>(),
    notify: vi.fn<SourceEditorLanguageServiceApi['notify']>(async () => undefined),
    onNotification: vi.fn<SourceEditorLanguageServiceApi['onNotification']>((handler) => {
      notificationHandlers.push(handler)
      return () => {
        const index = notificationHandlers.indexOf(handler)
        if (index !== -1) {
          notificationHandlers.splice(index, 1)
        }
      }
    }),
    _notificationHandlers: notificationHandlers
  }
}

function emitNotification(
  api: TestLanguageServiceApi,
  notification: SourceEditorLanguageServiceServerNotification
): void {
  for (const handler of api._notificationHandlers) {
    handler(notification)
  }
}
