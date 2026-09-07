import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createDocumentIntelligenceProviderApi } from '../../../../../packages/editor/src/document-intelligence/provider-api'

const workspace = () => createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': 'Hello' } })
function harness() {
  const pending: Array<{ resolve(value: unknown): void; reject(error: unknown): void }> = []
  const inspectTable = vi.fn(() => new Promise((resolve, reject) => pending.push({ resolve, reject })))
  const prepareTableEdit = vi.fn(async () => null)
  const provider = createDocumentIntelligenceProviderApi({ inspectTable, prepareTableEdit } as unknown as TylinaApi['documentIntelligence'])!
  return { pending, inspectTable, prepareTableEdit, provider }
}

test('identical in-flight reads share engine work but return independent response objects', async () => {
  const h = harness(), request = { workspace: workspace(), filePath: '/project/main.typ', startOffset: 0, endOffset: 5 }
  const first = h.provider.inspectTable(request), second = h.provider.inspectTable({ ...request })
  expect(h.inspectTable).toHaveBeenCalledOnce()
  h.pending[0].resolve({ cells: [{ value: 'Hello' }] })
  const [a, b] = await Promise.all([first, second]) as unknown as Array<{ cells: Array<{ value: string }> }>
  a.cells[0].value = 'Changed by a consumer'
  expect(b.cells[0].value).toBe('Hello')
  const third = h.provider.inspectTable(request)
  expect(h.inspectTable).toHaveBeenCalledTimes(2)
  h.pending[1].resolve(null)
  await third
})

test('equal revision numbers never merge different workspace snapshots or different query ranges', async () => {
  const h = harness(), request = { workspace: workspace(), filePath: '/project/main.typ', startOffset: 0, endOffset: 5 }
  const a = h.provider.inspectTable(request)
  const b = h.provider.inspectTable({ ...request, workspace: workspace() })
  const c = h.provider.inspectTable({ ...request, startOffset: 1 })
  expect(h.inspectTable).toHaveBeenCalledTimes(3)
  h.pending.forEach(p => p.resolve(null))
  await Promise.all([a, b, c])
})

test('editing requests form a barrier and old completion cannot remove a newer shared read', async () => {
  const h = harness(), request = { workspace: workspace(), filePath: '/project/main.typ', startOffset: 0, endOffset: 5 }
  const old = h.provider.inspectTable(request)
  await h.provider.prepareTableEdit({ ...request } as Parameters<typeof h.provider.prepareTableEdit>[0])
  const fresh = h.provider.inspectTable(request)
  expect(h.inspectTable).toHaveBeenCalledTimes(2)
  h.pending[0].resolve(null); await old
  const joined = h.provider.inspectTable(request)
  expect(h.inspectTable).toHaveBeenCalledTimes(2)
  h.pending[1].resolve(null)
  await Promise.all([fresh, joined])
})

test('cancellation rejects all joined readers and permits a fresh retry', async () => {
  const h = harness(), request = { workspace: workspace(), filePath: '/project/main.typ', startOffset: 0, endOffset: 5 }
  const a = expect(h.provider.inspectTable(request)).rejects.toMatchObject({ name: 'AbortError' })
  const b = expect(h.provider.inspectTable(request)).rejects.toMatchObject({ name: 'AbortError' })
  h.pending[0].resolve({ '$tylina:engine-cancelled': true })
  await Promise.all([a, b])
  const next = h.provider.inspectTable(request)
  expect(h.inspectTable).toHaveBeenCalledTimes(2)
  h.pending[1].resolve(null); await next
})
