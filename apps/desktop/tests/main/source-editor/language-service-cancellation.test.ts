import { expect, test, vi } from 'vitest'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

function controlledTransport() {
  const pending: { resolve(value: unknown): void; reject(error: Error): void }[] = []
  return {
    pending,
    request: vi.fn(() => new Promise<unknown>((resolve, reject) => pending.push({ resolve, reject }))),
    notify: vi.fn(async () => undefined),
    onNotification: vi.fn(() => vi.fn()), onRequest: vi.fn(() => vi.fn()),
    dispose: vi.fn((error = new Error('Disposed')) => { for (const call of pending) call.reject(error) })
  }
}
function setup() {
  const transports: ReturnType<typeof controlledTransport>[] = []
  const create = vi.fn(() => { const transport = controlledTransport(); transports.push(transport); return transport })
  const service = createSourceEditorLanguageService({ command: 'tinymist', args: ['lsp'] }, create)
  return { service, create, transports }
}

test('pre-cancelled language requests do not start a process', async () => {
  const { service, create } = setup()
  const controller = new AbortController(); controller.abort()
  try {
    await expect(service.request('initialize', { rootUri: 'file:///project' }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(service.request('textDocument/hover', {}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(create).not.toHaveBeenCalled()
  } finally { service.dispose?.() }
})

test('cancelling one shared initializer preserves another caller and the established session', async () => {
  const { service, transports } = setup()
  const controller = new AbortController(), reset = vi.fn()
  service.onReset!(reset)
  try {
    const first = service.request('initialize', { rootUri: 'file:///project' }, controller.signal).catch((error) => error)
    const second = service.request('initialize', { rootUri: 'file:///project' })
    controller.abort()
    expect(transports[0].dispose).not.toHaveBeenCalled()
    transports[0].pending[0].resolve({ capabilities: {} })
    expect(await first).toMatchObject({ name: 'AbortError' })
    expect(await second).toEqual({ capabilities: {} })
    expect(reset).not.toHaveBeenCalled()
    expect(transports[0].request).toHaveBeenCalledOnce()
    expect(await service.request('initialize', { rootUri: 'file:///project' })).toEqual({ capabilities: {} })
  } finally { service.dispose?.() }
})

test('cancellation stops the owned process, resets mirrors, and rejects all of its pending queries', async () => {
  const { service, transports } = setup()
  const controller = new AbortController(), reset = vi.fn()
  service.onReset!(reset)
  const first = service.request('textDocument/hover', {}, controller.signal).catch((error) => error)
  const second = service.request('textDocument/completion', {}).catch((error) => error)
  try {
    controller.abort()
    expect(transports[0].dispose).toHaveBeenCalledWith(expect.any(EngineOperationCancelled))
    expect(reset).toHaveBeenCalledWith({})
    expect(await first).toMatchObject({ name: 'AbortError' })
    expect(await second).toBeInstanceOf(EngineOperationCancelled)
    const next = service.request('initialize', { rootUri: 'file:///project' })
    transports[1].pending[0].resolve({ capabilities: {} })
    expect(await next).toEqual({ capabilities: {} })
  } finally { service.dispose?.() }
})

test('a cancelled initializer cannot clear a fresh initialization for the same root', async () => {
  const { service, transports } = setup()
  const controller = new AbortController()
  try {
    const first = service.request('initialize', { rootUri: 'file:///project' }, controller.signal).catch((error) => error)
    controller.abort()
    const second = service.request('initialize', { rootUri: 'file:///project' })
    transports[1].pending[0].resolve({ capabilities: {} })
    expect(await first).toMatchObject({ name: 'AbortError' })
    expect(await second).toEqual({ capabilities: {} })
    expect(await service.request('initialize', { rootUri: 'file:///project' })).toEqual({ capabilities: {} })
    expect(transports).toHaveLength(2)
    expect(transports[1].request).toHaveBeenCalledOnce()
  } finally { service.dispose?.() }
})

test('aborting a completed request never resets the next request', async () => {
  const { service, transports } = setup()
  const controller = new AbortController(), reset = vi.fn()
  const remove = vi.spyOn(controller.signal, 'removeEventListener')
  service.onReset!(reset)
  try {
    const first = service.request('textDocument/hover', {}, controller.signal)
    transports[0].pending[0].resolve(null)
    await first
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
    const second = service.request('textDocument/hover', {})
    controller.abort()
    expect(reset).not.toHaveBeenCalled()
    transports[0].pending[1].resolve('current')
    expect(await second).toBe('current')
  } finally { service.dispose?.() }
})

test('a slow-operation observer cancels the native owner and removes its completed status', async () => {
  const transport = controlledTransport()
  const finish = vi.fn()
  let cancel!: () => void
  const observe = vi.fn((operation: { cancel(): void }) => { cancel = operation.cancel; return finish })
  const service = createSourceEditorLanguageService({ command: 'tinymist', args: ['lsp'] }, () => transport, observe)
  try {
    const request = service.request('textDocument/hover', {}).catch((error) => error)
    expect(observe).toHaveBeenCalledWith({ kind: 'textDocument/hover', cancel: expect.any(Function) })
    cancel()
    expect(await request).toBeInstanceOf(EngineOperationCancelled)
    expect(finish).toHaveBeenCalledOnce()
  } finally { service.dispose?.() }
})
