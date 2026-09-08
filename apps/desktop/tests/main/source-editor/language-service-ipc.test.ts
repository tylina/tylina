import { describe, expect, test, vi } from 'vitest'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

import {
  SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS,
  type SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import { forwardSourceEditorLanguageServiceNotifications, registerSourceEditorLanguageServiceIpc } from '../../../src/main/source-editor/language-service-ipc'
import { createSourceEditorLanguageService, type SourceEditorLanguageService } from '@tylina/node-runtime/language-service'

describe('source editor language service IPC', () => {
  test('preserves explicit cancellation through Electron serialization without masking failures', async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const service: SourceEditorLanguageService = {
      request: vi.fn().mockRejectedValueOnce(new EngineOperationCancelled()).mockRejectedValueOnce(new Error('LSP failed')),
      notify: vi.fn(), onNotification: vi.fn()
    }
    registerSourceEditorLanguageServiceIpc({ handle: (channel, handler) => { handlers.set(channel, handler) } }, service)
    const request = () => handlers.get(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request)!({}, { method: 'textDocument/hover', params: {} })
    await expect(request()).resolves.toEqual({ '$tylina:engine-cancelled': true })
    await expect(request()).rejects.toThrow('LSP failed')
  })

  test('forwards reset independently from ordinary notifications and releases both subscriptions', () => {
    let reset!: () => void
    const stopReset = vi.fn(), stopNotifications = vi.fn()
    const service: SourceEditorLanguageService = {
      request: vi.fn(), notify: vi.fn(), onNotification: () => stopNotifications,
      onReset: (handler) => { reset = () => handler({}); return stopReset }
    }
    const webContents = { send: vi.fn() }
    const stop = forwardSourceEditorLanguageServiceNotifications({ service, webContents })
    reset()
    expect(webContents.send).toHaveBeenCalledExactlyOnceWith(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.reset, {})
    stop()
    expect(stopReset).toHaveBeenCalledTimes(1)
    expect(stopNotifications).toHaveBeenCalledTimes(1)
  })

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
            { section: 'tinymist.formatterMode' },
            { section: 'tinymist.triggerSuggest' },
            { section: 'tinymist.supportHtmlInMarkdown' },
            { section: 'tinymist.delegateFsRequests' },
            { section: 'unknown.section' }
          ]
        }
      })
    ).toEqual(['typstyle', true, true, false, null])

    unsubscribe()
    service.dispose?.()

    expect(transport.dispose).toHaveBeenCalled()
  })

  test('rejects traffic after disposal without starting another process', async () => {
    const transport = {
      request: vi.fn(async () => ({})),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const createTransport = vi.fn(() => transport)
    const service = createSourceEditorLanguageService(
      { command: 'tinymist', args: ['lsp'] }, createTransport
    )
    await service.request('initialize', { rootUri: 'untitled:///' })
    service.dispose?.()
    service.dispose?.()

    await expect(service.request('initialize', {})).rejects.toThrow('disposed')
    await expect(service.request('textDocument/hover', {})).rejects.toThrow('disposed')
    await expect(service.notify('initialized', {})).rejects.toThrow('disposed')
    expect(createTransport).toHaveBeenCalledTimes(1)
    expect(transport.dispose).toHaveBeenCalledTimes(1)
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

  test('restarts Tinymist transport when renderer initializes a different workspace root', async () => {
    const firstTransport = {
      request: vi.fn(async () => ({ capabilities: { hoverProvider: true } })),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const secondTransport = {
      request: vi.fn(async () => ({ capabilities: { completionProvider: {} } })),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const createTransport = vi
      .fn()
      .mockReturnValueOnce(firstTransport)
      .mockReturnValueOnce(secondTransport)
    const service = createSourceEditorLanguageService(
      { command: 'tinymist', args: ['lsp'] },
      createTransport
    )
    const firstInitialize = {
      rootUri: 'file:///Users/example/workspace/paper-a',
      workspaceFolders: [{ uri: 'file:///Users/example/workspace/paper-a', name: 'paper-a' }]
    }
    const secondInitialize = {
      rootUri: 'file:///Users/example/workspace/paper-b',
      workspaceFolders: [{ uri: 'file:///Users/example/workspace/paper-b', name: 'paper-b' }]
    }

    await expect(service.request('initialize', firstInitialize)).resolves.toEqual({
      capabilities: { hoverProvider: true }
    })
    await service.notify('initialized', {})
    await expect(service.request('initialize', secondInitialize)).resolves.toEqual({
      capabilities: { completionProvider: {} }
    })
    await service.notify('initialized', {})

    expect(createTransport).toHaveBeenCalledTimes(2)
    expect(firstTransport.request).toHaveBeenCalledWith('initialize', firstInitialize)
    expect(secondTransport.request).toHaveBeenCalledWith('initialize', secondInitialize)
    expect(firstTransport.notify).toHaveBeenCalledWith('initialized', {})
    expect(secondTransport.notify).toHaveBeenCalledWith('initialized', {})
    expect(firstTransport.dispose).toHaveBeenCalledTimes(1)
    expect(secondTransport.dispose).not.toHaveBeenCalled()
  })

  test('does not let a delayed initialize failure clear a restarted Tinymist session', async () => {
    const firstInitialize = createDeferred<unknown>()
    const secondInitializeResult = { capabilities: { completionProvider: {} } }
    const firstTransport = {
      request: vi.fn(async () => firstInitialize.promise),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const secondTransport = {
      request: vi.fn(async () => secondInitializeResult),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => vi.fn()),
      onRequest: vi.fn(() => vi.fn()),
      dispose: vi.fn()
    }
    const createTransport = vi
      .fn()
      .mockReturnValueOnce(firstTransport)
      .mockReturnValueOnce(secondTransport)
    const service = createSourceEditorLanguageService(
      { command: 'tinymist', args: ['lsp'] },
      createTransport
    )
    const firstInitializeParams = {
      rootUri: 'file:///Users/example/workspace/paper-a',
      workspaceFolders: [{ uri: 'file:///Users/example/workspace/paper-a', name: 'paper-a' }]
    }
    const secondInitializeParams = {
      rootUri: 'file:///Users/example/workspace/paper-b',
      workspaceFolders: [{ uri: 'file:///Users/example/workspace/paper-b', name: 'paper-b' }]
    }

    const firstInitializeRequest = service
      .request('initialize', firstInitializeParams)
      .catch((error: unknown) => error)
    await expect(service.request('initialize', secondInitializeParams)).resolves.toBe(
      secondInitializeResult
    )
    firstInitialize.reject(new Error('old root failed'))
    const firstError = await firstInitializeRequest

    expect(firstError).toBeInstanceOf(Error)
    expect((firstError as Error).message).toBe('old root failed')
    await expect(service.request('initialize', secondInitializeParams)).resolves.toBe(
      secondInitializeResult
    )
    expect(createTransport).toHaveBeenCalledTimes(2)
    expect(firstTransport.dispose).toHaveBeenCalledTimes(1)
    expect(secondTransport.request).toHaveBeenCalledTimes(1)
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
    }, undefined)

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
