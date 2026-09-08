import { EventEmitter } from 'node:events'
import { expect, test, vi } from 'vitest'
import { createEngineRequestCancellation } from '../../../src/main/engine-request-cancellation'
import { registerSourceEditorLanguageServiceIpc } from '../../../src/main/source-editor/language-service-ipc'
import { SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS as channels } from '@tylina/editor-host/source-editor-language-service'

class Sender extends EventEmitter { isDestroyed() { return false } }

test('Electron cancellation is sender scoped, forwards an actual signal and preserves cancellation across IPC', async () => {
  const handlers = new Map<string, (event: unknown, request: unknown) => unknown>()
  let owned!: AbortSignal
  registerSourceEditorLanguageServiceIpc({ handle: (channel, handler) => { handlers.set(channel, handler) } }, {
    request: (_method, _params, signal) => {
      owned = signal!
      return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }))
    }, notify: vi.fn(), onNotification: () => () => {}
  })
  const sender = new Sender(), foreign = new Sender()
  const result = handlers.get(channels.request)!({ sender }, { requestId: 'notes', method: 'workspace/executeCommand', params: {} })
  await handlers.get(channels.cancelRequest)!({ sender: foreign }, 'notes')
  expect(owned.aborted).toBe(false)
  await handlers.get(channels.cancelRequest)!({ sender }, 'notes')
  await expect(result).resolves.toEqual({ '$tylina:engine-cancelled': true })
})

test('destroying the owning Electron sender aborts outstanding requests', async () => {
  const owner = createEngineRequestCancellation(), sender = new Sender()
  const result = owner.run({ sender }, 'compile', (signal) => new Promise((_, reject) => {
    signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })
  }))
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' })
  sender.emit('destroyed')
  await rejected
})
