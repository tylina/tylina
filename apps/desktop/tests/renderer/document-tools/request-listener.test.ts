import { EMPTY_TYLINA_OWNED_VIEWS } from '@tylina/editor-host/view-control'
import { expect, test, vi } from 'vitest'
import type { DocumentToolControlApi } from '@tylina/editor-host/tylina-mcp-control'
import { listenForDocumentToolRequests } from '../../../../../packages/editor/src/document-tools/request-listener'
import { createViewControl } from '../../../../../packages/editor/src/document-tools/view-control'

function transport() {
  let request!: Parameters<DocumentToolControlApi['onRequest']>[0]
  let cancel!: (id: string) => void
  const unsubscribe = vi.fn(), unsubscribeCancel = vi.fn()
  const api: DocumentToolControlApi = {
    onRequest(handler) { request = handler; return unsubscribe },
    onCancel(handler) { cancel = handler; return unsubscribeCancel },
  }
  return { api, unsubscribe, unsubscribeCancel,
    request: (id: string, signal?: AbortSignal) => request({ kind: 'get-view-state', requestId: id, workspaceIdentityPath: '/workspace' }, signal),
    cancel: (id: string) => cancel(id) }
}

test('IPC cancellation creates a real renderer signal and releases the actual view controller wait', async () => {
  const wire = transport(), view = createViewControl()
  const apply = vi.fn()
  view.publish({ scope: '/workspace', apply,
    state: { ...EMPTY_TYLINA_OWNED_VIEWS, mode: 'document', slides: false, workspace: true, agent: null, terminal: null, templates: false } })
  const dispose = listenForDocumentToolRequests(wire.api, async (_request, signal) => ({
    kind: 'set-view', state: await view.set({ target: 'workspace', value: false }, signal, '/workspace'),
  }))
  try {
    const request = wire.request('pending')
    const rejected = expect(request).rejects.toThrow('cancelled')
    wire.cancel('unrelated')
    wire.cancel('pending')
    await rejected
    expect(apply).toHaveBeenCalledOnce()
    expect(view.read().workspace).toBe(true)
  } finally { dispose(); view.reset() }
})

test('disposal aborts retained requests and late results cannot become successful receipts', async () => {
  const wire = transport()
  let signal!: AbortSignal, finish!: () => void
  const wait = new Promise<void>((resolve) => { finish = resolve })
  const dispose = listenForDocumentToolRequests(wire.api, async (_request, requestSignal) => {
    signal = requestSignal; await wait
    return { kind: 'get-current-main-file', mainFile: 'main.typ' }
  })
  const request = wire.request('pending')
  const rejected = expect(request).rejects.toThrow('disposed')
  dispose()
  expect(signal.aborted).toBe(true)
  expect(wire.unsubscribe).toHaveBeenCalledOnce()
  expect(wire.unsubscribeCancel).toHaveBeenCalledOnce()
  finish(); await rejected
  await expect(wire.request('late')).rejects.toThrow('disposed')
})

test('an already cancelled browser request never invokes the editor', async () => {
  const wire = transport(), abort = new AbortController()
  const handle = vi.fn()
  const dispose = listenForDocumentToolRequests(wire.api, handle)
  try {
    abort.abort(new Error('Browser cancelled'))
    await expect(wire.request('cancelled', abort.signal)).rejects.toThrow('Browser cancelled')
    expect(handle).not.toHaveBeenCalled()
  } finally { dispose() }
})
