import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type {
  SourceEditorLanguageServiceApi,
  SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import { createSourceEditorTextDocumentChange } from '../../../src/source-editor/language-service/bridge'
import { createSourceEditorLanguageServiceSession } from '../../../src/source-editor/language-service/session'
import {
  createSourceEditorDocument,
  createSourceEditorUri
} from '../../../src/source-editor/model'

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

    expect(vi.mocked(api.request).mock.calls.map(([message]) => message.method)).toEqual([
      'initialize',
      'workspace/executeCommand'
    ])
    expect(vi.mocked(api.request).mock.calls[0]?.[0]).toEqual(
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

  test('tracks whether Tinymist supports completion item resolve', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValueOnce({
      capabilities: {
        completionProvider: {
          resolveProvider: false
        }
      }
    })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#rect()\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    expect(session.supportsCompletionItemResolve()).toBe(false)

    await session.syncDocument({
      workspace,
      document: createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    })

    expect(session.supportsCompletionItemResolve()).toBe(false)

    vi.mocked(api.request).mockResolvedValueOnce({
      capabilities: {
        completionProvider: {
          resolveProvider: true
        }
      }
    })
    const nextWorkspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': '#circle()\n'
      }
    })

    await session.syncDocument({
      workspace: nextWorkspace,
      document: createSourceEditorDocument({
        workspace: nextWorkspace,
        filePath: nextWorkspace.mainFilePath
      })
    })

    expect(session.supportsCompletionItemResolve()).toBe(true)
  })

  test('requests completion from an isolated document and closes only that document', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockImplementation(async (message) => {
      if (message.method === 'initialize') return { capabilities: {} }
      if (message.method === 'textDocument/completion') {
        return [{ label: 'canvas.bracket', kind: 3 }]
      }
      return null
    })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#let canvas(body) = body\n'
      }
    })
    const filePath = '/untitled/.tylina-slide-completion.typ'
    const text = `${workspace.files[workspace.mainFilePath].contents}\n#none`
    const document = {
      filePath,
      uri: createSourceEditorUri({ workspace, filePath }),
      languageId: 'typst',
      version: workspace.sourceRevision + 1,
      text
    }
    const session = createSourceEditorLanguageServiceSession({ api })

    const response = await session.requestEphemeralCompletion<unknown[]>({
      workspace,
      document,
      offset: text.length - 'none'.length,
      context: { triggerKind: 2, triggerCharacter: '#' }
    })

    expect(response).toEqual([{ label: 'canvas.bracket', kind: 3 }])
    const completionRequest = vi.mocked(api.request).mock.calls
      .map(([message]) => message)
      .find((message) => message.method === 'textDocument/completion')
    expect(completionRequest).toMatchObject({
      params: {
        textDocument: { uri: 'untitled:///.tylina-slide-completion.typ' },
        position: { line: 2, character: 1 },
        context: { triggerKind: 2, triggerCharacter: '#' }
      }
    })
    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'textDocument/didOpen',
      'textDocument/didClose'
    ])
    expect(vi.mocked(api.notify).mock.calls.at(-1)?.[0]).toMatchObject({
      params: { textDocument: { uri: 'untitled:///.tylina-slide-completion.typ' } }
    })
  })

  test('serializes completion probes that reuse an ephemeral document URI', async () => {
    const api = createLanguageServiceApi()
    const firstCompletion = createDeferred<unknown>()
    let completionRequests = 0
    vi.mocked(api.request).mockImplementation(async (message) => {
      if (message.method === 'initialize') return { capabilities: {} }
      if (message.method !== 'textDocument/completion') return null
      completionRequests += 1
      return completionRequests === 1 ? firstCompletion.promise : [{ label: 'second' }]
    })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: { '/untitled/main.typ': '#let canvas(body) = body\n' }
    })
    const filePath = '/untitled/.tylina-slide-completion.typ'
    const document = {
      filePath,
      uri: createSourceEditorUri({ workspace, filePath }),
      languageId: 'typst',
      version: 1,
      text: '#none'
    }
    const session = createSourceEditorLanguageServiceSession({ api })

    const first = session.requestEphemeralCompletion({
      workspace,
      document,
      offset: 1
    })
    await vi.waitFor(() => expect(completionRequests).toBe(1))
    const second = session.requestEphemeralCompletion<unknown[]>({
      workspace,
      document: { ...document, version: 2, text: '#page' },
      offset: 1
    })
    await Promise.resolve()
    expect(completionRequests).toBe(1)

    firstCompletion.resolve([{ label: 'first' }])
    await expect(first).resolves.toEqual([{ label: 'first' }])
    await expect(second).resolves.toEqual([{ label: 'second' }])
    expect(completionRequests).toBe(2)
    expect(vi.mocked(api.notify).mock.calls
      .filter(([message]) => message.method === 'textDocument/didClose')).toHaveLength(2)
  })

  test('syncs imported workspace Typst files alongside the active source document', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": dep\n#dep\n',
        '/untitled/dep.typ': '#let dep = [依赖文本]\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })

    const notifications = vi.mocked(api.notify).mock.calls.map(([message]) => message)
    expect(notifications.map((message) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'textDocument/didOpen'
    ])
    expect(notifications[1]).toMatchObject({
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri: 'untitled:///main.typ',
          text: '#import "dep.typ": dep\n#dep\n'
        }
      }
    })
    expect(notifications[2]).toMatchObject({
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri: 'untitled:///dep.typ',
          text: '#let dep = [依赖文本]\n'
        }
      }
    })
  })

  test('pins the Tinymist main file after workspace documents are synced', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '#import "chapter.typ": body\n#body\n',
        '/Users/example/workspace/paper/chapter.typ': '#let body = [Chapter]\n'
      }
    })
    const switchedWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/chapter.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '#import "chapter.typ": body\n#body\n',
        '/Users/example/workspace/paper/chapter.typ': '#let body = [Chapter]\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({
      workspace,
      document: createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    })
    await session.syncDocument({
      workspace,
      document: createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    })
    await session.syncDocument({
      workspace: switchedWorkspace,
      document: createSourceEditorDocument({
        workspace: switchedWorkspace,
        filePath: switchedWorkspace.mainFilePath
      })
    })

    const executeCommands = vi
      .mocked(api.request)
      .mock.calls.map(([message]) => message)
      .filter((message) => message.method === 'workspace/executeCommand')
    expect(executeCommands).toEqual([
      {
        method: 'workspace/executeCommand',
        params: {
          command: 'tinymist.pinMain',
          arguments: ['/Users/example/workspace/paper/main.typ']
        }
      },
      {
        method: 'workspace/executeCommand',
        params: {
          command: 'tinymist.pinMain',
          arguments: ['/Users/example/workspace/paper/chapter.typ']
        }
      }
    ])
  })

  test('pins a Draft through the Tinymist untitled path on Windows', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260725-212813',
      mainFilePath: '/drafts/20260725-212813/main.typ',
      files: {
        '/drafts/20260725-212813/main.typ': '= Draft\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({
      workspace,
      document: createSourceEditorDocument({
        workspace,
        filePath: workspace.mainFilePath
      })
    })

    expect(vi.mocked(api.request).mock.calls.map(([message]) => message)).toContainEqual({
      method: 'workspace/executeCommand',
      params: {
        command: 'tinymist.pinMain',
        arguments: ['/untitled/drafts/20260725-212813/main.typ']
      }
    })
  })

  test('reinitializes and reopens documents when the workspace root changes', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const firstWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper-a',
      mainFilePath: '/Users/example/workspace/paper-a/main.typ',
      files: {
        '/Users/example/workspace/paper-a/main.typ': '= Paper A\n'
      }
    })
    const secondWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper-b',
      mainFilePath: '/Users/example/workspace/paper-b/main.typ',
      files: {
        '/Users/example/workspace/paper-b/main.typ': '= Paper B\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({
      workspace: firstWorkspace,
      document: createSourceEditorDocument({
        workspace: firstWorkspace,
        filePath: firstWorkspace.mainFilePath
      })
    })
    await session.syncDocument({
      workspace: secondWorkspace,
      document: createSourceEditorDocument({
        workspace: secondWorkspace,
        filePath: secondWorkspace.mainFilePath
      })
    })

    const requests = vi.mocked(api.request).mock.calls.map(([message]) => message)
    expect(requests.map((message) => message.method)).toEqual([
      'initialize',
      'workspace/executeCommand',
      'initialize',
      'workspace/executeCommand'
    ])
    expect(requests[0]).toMatchObject({
      method: 'initialize',
      params: {
        rootPath: '/Users/example/workspace/paper-a',
        rootUri: 'file:///Users/example/workspace/paper-a'
      }
    })
    expect(requests[2]).toMatchObject({
      method: 'initialize',
      params: {
        rootPath: '/Users/example/workspace/paper-b',
        rootUri: 'file:///Users/example/workspace/paper-b'
      }
    })
    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'initialized',
      'textDocument/didOpen'
    ])
    expect(vi.mocked(api.notify).mock.calls[3]?.[0]).toMatchObject({
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri: 'file:///Users/example/workspace/paper-b/main.typ',
          text: '= Paper B\n'
        }
      }
    })
  })

  test('ignores delayed sync work from a previous workspace root', async () => {
    const api = createLanguageServiceApi()
    const firstInitialize = createDeferred<unknown>()
    const secondInitialize = createDeferred<unknown>()
    vi.mocked(api.request).mockImplementation(async (message) => {
      if (message.method === 'initialize') {
        const rootUri = getRequestRootUri(message)
        if (rootUri === 'file:///Users/example/workspace/paper-a') {
          return firstInitialize.promise
        }
        if (rootUri === 'file:///Users/example/workspace/paper-b') {
          return secondInitialize.promise
        }
      }
      return {}
    })
    const firstWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper-a',
      mainFilePath: '/Users/example/workspace/paper-a/main.typ',
      files: {
        '/Users/example/workspace/paper-a/main.typ': '= Paper A\n'
      }
    })
    const secondWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper-b',
      mainFilePath: '/Users/example/workspace/paper-b/main.typ',
      files: {
        '/Users/example/workspace/paper-b/main.typ': '= Paper B\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    const firstSync = session.syncDocument({
      workspace: firstWorkspace,
      document: createSourceEditorDocument({
        workspace: firstWorkspace,
        filePath: firstWorkspace.mainFilePath
      })
    })
    await Promise.resolve()
    const secondSync = session.syncDocument({
      workspace: secondWorkspace,
      document: createSourceEditorDocument({
        workspace: secondWorkspace,
        filePath: secondWorkspace.mainFilePath
      })
    })

    secondInitialize.resolve({})
    await secondSync
    firstInitialize.resolve({})
    await firstSync

    const didOpenNotifications = vi
      .mocked(api.notify)
      .mock.calls.map(([message]) => message)
      .filter((message) => message.method === 'textDocument/didOpen')
    expect(didOpenNotifications).toEqual([
      {
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: 'file:///Users/example/workspace/paper-b/main.typ',
            languageId: 'typst',
            version: 1,
            text: '= Paper B\n'
          }
        }
      }
    ])
    expect(
      vi
        .mocked(api.request)
        .mock.calls.map(([message]) => message)
        .filter((message) => message.method === 'workspace/executeCommand')
    ).toEqual([
      {
        method: 'workspace/executeCommand',
        params: {
          command: 'tinymist.pinMain',
          arguments: ['/Users/example/workspace/paper-b/main.typ']
        }
      }
    ])
  })

  test('only syncs the latest features after delayed configuration updates', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const firstConfiguration = createDeferred<void>()
    const secondConfiguration = createDeferred<void>()
    const configurationSettings: string[][] = []
    vi.mocked(api.notify).mockImplementation(async (message) => {
      if (message.method !== 'workspace/didChangeConfiguration') return
      const params = message.params as { settings: { typstExtraArgs: string[] } }
      configurationSettings.push(params.settings.typstExtraArgs)
      if (configurationSettings.length === 1) await firstConfiguration.promise
      if (configurationSettings.length === 2) await secondConfiguration.promise
    })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: { '/untitled/main.typ': '= Stable source\n' }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })
    await session.closeWorkspaceDocuments()
    const start = vi.mocked(api.notify).mock.calls.length
    const enabledWorkspace = { ...workspace, experimentalFeatures: ['html'] as 'html'[] }
    const disabledWorkspace = { ...workspace, experimentalFeatures: [] as 'html'[] }
    const enabledSync = session.syncDocument({
      workspace: enabledWorkspace,
      document: createSourceEditorDocument({ workspace: enabledWorkspace, filePath: workspace.mainFilePath })
    })
    await vi.waitFor(() => expect(configurationSettings).toHaveLength(1))

    const disabledSync = session.syncDocument({
      workspace: disabledWorkspace,
      document: createSourceEditorDocument({ workspace: disabledWorkspace, filePath: workspace.mainFilePath })
    })
    firstConfiguration.resolve()
    await vi.waitFor(() => expect(configurationSettings).toHaveLength(2))
    await enabledSync

    const pendingNotifications = vi.mocked(api.notify).mock.calls
      .slice(start)
      .map(([message]) => message)
    expect(pendingNotifications.filter((message) => message.method === 'textDocument/didOpen')).toEqual([])
    expect(configurationSettings).toEqual([
      ['--features', 'html'],
      []
    ])

    secondConfiguration.resolve()
    await Promise.all([enabledSync, disabledSync])
    const completedNotifications = vi.mocked(api.notify).mock.calls
      .slice(start)
      .map(([message]) => message)
    expect(completedNotifications.filter((message) => message.method === 'textDocument/didOpen')).toHaveLength(1)
    session.dispose()
  })

  test('syncs workspace resources through Tinymist fsChange after initialize', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#image("images/logo.svg")\n#csv("data/table.csv")\n'
      },
      resources: {
        '/untitled/images/logo.svg': {
          path: '/untitled/images/logo.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        },
        '/untitled/data/table.csv': {
          path: '/untitled/data/table.csv',
          kind: 'data'
        }
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })

    expect(vi.mocked(api.request).mock.calls.map(([message]) => message.method)).toEqual([
      'initialize',
      'tinymist/fsChange',
      'workspace/executeCommand'
    ])
    expect(vi.mocked(api.request).mock.calls[1]?.[0]).toEqual({
      method: 'tinymist/fsChange',
      params: {
        inserts: [
          {
            uri: 'untitled:///data/table.csv',
            content: {
              type: 'err',
              error: 'resource content unavailable'
            }
          },
          {
            uri: 'untitled:///images/logo.svg',
            content: {
              type: 'ok',
              content: 'PHN2ZyAvPg=='
            }
          }
        ],
        removes: [],
        isSync: false, isMemory: true
      }
    })
    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen'
    ])
  })

  test('syncs changed and removed workspace resources incrementally', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#image("images/logo.svg")\n#csv("data/table.csv")\n'
      },
      resources: {
        '/untitled/images/logo.svg': {
          path: '/untitled/images/logo.svg',
          kind: 'image',
          contentsBase64: 'b2xk'
        },
        '/untitled/data/table.csv': {
          path: '/untitled/data/table.csv',
          kind: 'data',
          contentsBase64: 'MSwyCg=='
        }
      }
    })
    const updatedWorkspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#image("images/logo.svg")\n#csv("data/table.csv")\n'
      },
      resources: {
        '/untitled/images/logo.svg': {
          path: '/untitled/images/logo.svg',
          kind: 'image',
          contentsBase64: 'bmV3'
        }
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const updatedDocument = createSourceEditorDocument({
      workspace: updatedWorkspace,
      filePath: updatedWorkspace.mainFilePath
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })
    await session.syncDocument({ workspace, document })
    await session.syncDocument({ workspace: updatedWorkspace, document: updatedDocument })

    const fsChangeRequests = vi
      .mocked(api.request)
      .mock.calls.map(([message]) => message)
      .filter((message) => message.method === 'tinymist/fsChange')
    expect(fsChangeRequests).toEqual([
      {
        method: 'tinymist/fsChange',
        params: {
          inserts: [
            {
              uri: 'untitled:///data/table.csv',
              content: {
                type: 'ok',
                content: 'MSwyCg=='
              }
            },
            {
              uri: 'untitled:///images/logo.svg',
              content: {
                type: 'ok',
                content: 'b2xk'
              }
            }
          ],
          removes: [],
          isSync: false, isMemory: true
        }
      },
      {
        method: 'tinymist/fsChange',
        params: {
          inserts: [
            {
              uri: 'untitled:///images/logo.svg',
              content: {
                type: 'ok',
                content: 'bmV3'
              }
            }
          ],
          removes: ['untitled:///data/table.csv'],
          isSync: false, isMemory: true
        }
      }
    ])
  })

  test('closes all synced workspace documents when the source editor surface is closed', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#import "dep.typ": dep\n#dep\n',
        '/untitled/dep.typ': '#let dep = [依赖文本]\n'
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })
    await session.closeWorkspaceDocuments()

    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'textDocument/didOpen',
      'textDocument/didClose',
      'textDocument/didClose'
    ])
    expect(vi.mocked(api.notify).mock.calls.at(-2)?.[0]).toEqual({
      method: 'textDocument/didClose',
      params: {
        textDocument: {
          uri: 'untitled:///main.typ'
        }
      }
    })
    expect(vi.mocked(api.notify).mock.calls.at(-1)?.[0]).toEqual({
      method: 'textDocument/didClose',
      params: {
        textDocument: {
          uri: 'untitled:///dep.typ'
        }
      }
    })
  })

  test('removes synced workspace resources when the source editor surface is closed', async () => {
    const api = createLanguageServiceApi()
    vi.mocked(api.request).mockResolvedValue({ capabilities: {} })
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '#image("images/logo.svg")\n'
      },
      resources: {
        '/untitled/images/logo.svg': {
          path: '/untitled/images/logo.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })
    const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
    const session = createSourceEditorLanguageServiceSession({ api })

    await session.syncDocument({ workspace, document })
    await session.closeWorkspaceDocuments()

    const fsChangeRequests = vi
      .mocked(api.request)
      .mock.calls.map(([message]) => message)
      .filter((message) => message.method === 'tinymist/fsChange')
    expect(fsChangeRequests.at(-1)).toEqual({
      method: 'tinymist/fsChange',
      params: {
        inserts: [],
        removes: ['untitled:///images/logo.svg'],
        isSync: false, isMemory: true
      }
    })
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
    cancelRequest: vi.fn(async () => undefined),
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

function createDeferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
} {
  let resolve: (value: T) => void = () => undefined
  let reject: (error: unknown) => void = () => undefined
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve
    reject = innerReject
  })
  return { promise, resolve, reject }
}

function getRequestRootUri(
  message: Parameters<SourceEditorLanguageServiceApi['request']>[0]
): string | null {
  const params = message.params
  if (typeof params !== 'object' || params === null || !('rootUri' in params)) {
    return null
  }
  return typeof params.rootUri === 'string' ? params.rootUri : null
}
