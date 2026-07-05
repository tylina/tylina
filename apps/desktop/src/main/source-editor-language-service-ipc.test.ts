import { describe, expect, test, vi } from 'vitest'

import {
  SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS,
  type SourceEditorLanguageServiceServerNotification
} from '../shared/source-editor-language-service'
import {
  createSourceEditorLanguageService,
  forwardSourceEditorLanguageServiceNotifications,
  registerSourceEditorLanguageServiceIpc,
  type SourceEditorLanguageService
} from './source-editor-language-service-ipc'

describe('source editor language service IPC', () => {
  test('starts the Tinymist transport lazily when renderer sends LSP traffic', async () => {
    const transportNotificationHandlers: Array<
      (notification: SourceEditorLanguageServiceServerNotification) => void
    > = []
    const transportRequestHandlers: Array<(request: unknown) => unknown> = []
    const transport = {
      request: vi.fn(async () => ({ contents: 'hover result' })),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn((handler) => {
        transportNotificationHandlers.push(handler)
        return vi.fn()
      }),
      onRequest: vi.fn((handler) => {
        transportRequestHandlers.push(handler)
        return vi.fn()
      }),
      dispose: vi.fn()
    }
    const createTransport = vi.fn(() => transport)
    const service = createSourceEditorLanguageService(
      { command: 'tinymist', args: ['lsp'] },
      createTransport
    )
    const notificationHandler = vi.fn()

    const unsubscribe = service.onNotification(notificationHandler)

    expect(createTransport).not.toHaveBeenCalled()

    await service.notify('initialized', {})

    expect(createTransport).toHaveBeenCalledTimes(1)
    expect(transport.notify).toHaveBeenCalledWith('initialized', {})

    await expect(service.request('textDocument/hover', {})).resolves.toEqual({
      contents: 'hover result'
    })
    expect(createTransport).toHaveBeenCalledTimes(1)

    transportNotificationHandlers[0]({
      method: 'textDocument/publishDiagnostics',
      params: { uri: 'untitled:///main.typ', diagnostics: [] }
    })

    expect(notificationHandler).toHaveBeenCalledWith({
      method: 'textDocument/publishDiagnostics',
      params: { uri: 'untitled:///main.typ', diagnostics: [] }
    })
    expect(transportRequestHandlers).toHaveLength(1)
    expect(
      transportRequestHandlers[0]({
        method: 'workspace/configuration',
        params: {
          items: [
            { section: 'tinymist.triggerSuggest' },
            { section: 'tinymist.supportHtmlInMarkdown' },
            { section: 'tinymist.delegateFsRequests' },
            { section: 'unknown.section' }
          ]
        }
      })
    ).toEqual([true, true, false, null])

    unsubscribe()
    service.dispose?.()

    expect(transport.dispose).toHaveBeenCalled()
  })

  test('keeps Tinymist initialize idempotent across renderer session reloads', async () => {
    const initializeResult = {
      capabilities: {
        completionProvider: {}
      }
    }
    const transport = {
      request: vi.fn(async () => initializeResult),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const service = createSourceEditorLanguageService(
      { command: 'tinymist', args: ['lsp'] },
      vi.fn(() => transport)
    )

    await expect(
      service.request('initialize', {
        rootUri: 'untitled:///',
        workspaceFolders: [{ uri: 'untitled:///', name: 'untitled' }]
      })
    ).resolves.toBe(initializeResult)
    await service.notify('initialized', {})

    await expect(
      service.request('initialize', {
        rootUri: 'untitled:///',
        workspaceFolders: [{ uri: 'untitled:///', name: 'untitled' }]
      })
    ).resolves.toBe(initializeResult)
    await service.notify('initialized', {})

    expect(transport.request).toHaveBeenCalledTimes(1)
    expect(transport.request).toHaveBeenCalledWith('initialize', {
      rootUri: 'untitled:///',
      workspaceFolders: [{ uri: 'untitled:///', name: 'untitled' }]
    })
    expect(transport.notify).toHaveBeenCalledTimes(1)
    expect(transport.notify).toHaveBeenCalledWith('initialized', {})
  })

  test('registers request and notification handlers without exposing the LSP process to renderer code', async () => {
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>()
    const service: SourceEditorLanguageService = {
      request: vi.fn(async () => ({ contents: 'hover result' })),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => () => undefined),
      dispose: vi.fn()
    }

    registerSourceEditorLanguageServiceIpc(
      {
        handle(channel, handler) {
          handlers.set(channel, handler)
        }
      },
      service
    )

    await expect(
      handlers.get(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request)?.({}, {
        method: 'textDocument/hover',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: 2 }
        }
      })
    ).resolves.toEqual({ contents: 'hover result' })
    expect(service.request).toHaveBeenCalledWith('textDocument/hover', {
      textDocument: { uri: 'untitled:///main.typ' },
      position: { line: 0, character: 2 }
    })

    await expect(
      handlers.get(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.notify)?.({}, {
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: 'untitled:///main.typ',
            languageId: 'typst',
            version: 1,
            text: '= 中文\n'
          }
        }
      })
    ).resolves.toBeUndefined()
    expect(service.notify).toHaveBeenCalledWith('textDocument/didOpen', {
      textDocument: {
        uri: 'untitled:///main.typ',
        languageId: 'typst',
        version: 1,
        text: '= 中文\n'
      }
    })
  })

  test('forwards Tinymist server notifications to renderer webContents', () => {
    const notificationHandlers: Array<
      (notification: SourceEditorLanguageServiceServerNotification) => void
    > = []
    const unsubscribe = vi.fn()
    const service: SourceEditorLanguageService = {
      request: vi.fn(),
      notify: vi.fn(),
      onNotification(handler) {
        notificationHandlers.push(handler)
        return unsubscribe
      }
    }
    const webContents = {
      send: vi.fn()
    }

    const stopForwarding = forwardSourceEditorLanguageServiceNotifications({
      service,
      webContents
    })

    notificationHandlers[0]({
      method: 'textDocument/publishDiagnostics',
      params: {
        uri: 'untitled:///main.typ',
        diagnostics: [
          {
            range: {
              start: { line: 0, character: 1 },
              end: { line: 0, character: 3 }
            },
            severity: 1,
            message: '中文 diagnostic'
          }
        ]
      }
    })

    expect(webContents.send).toHaveBeenCalledWith(
      SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification,
      {
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: 'untitled:///main.typ',
          diagnostics: [
            {
              range: {
                start: { line: 0, character: 1 },
                end: { line: 0, character: 3 }
              },
              severity: 1,
              message: '中文 diagnostic'
            }
          ]
        }
      }
    )

    stopForwarding()

    expect(unsubscribe).toHaveBeenCalled()
  })
})
