import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import { createSourceEditorLanguageServiceSession } from '../../../../../../packages/editor/src/source-editor/language-service/session'
import { createSourceEditorDocument } from '../../../../../../packages/editor/src/source-editor/model'

function fixture() {
  let initialize!: (value: unknown) => void
  const initialization = new Promise((resolve) => { initialize = resolve })
  const api: SourceEditorLanguageServiceApi = {
    cancelRequest: vi.fn(async () => undefined),
    request: vi.fn(async ({ method }) => method === 'initialize' ? initialization : {}),
    notify: vi.fn(async () => {}),
    onNotification: () => () => {}
  }
  const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '#tex' } })
  const document = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath })
  return { api, workspace, document, initialize, session: createSourceEditorLanguageServiceSession({ api }) }
}

test('language requests await the first source synchronization', async () => {
  const { session, workspace, document, initialize } = fixture()
  const syncing = session.syncDocument({ workspace, document })
  const ready = vi.fn()
  const waiting = session.whenDocumentReady(document).then(ready)
  await Promise.resolve()
  expect(ready).not.toHaveBeenCalled()
  initialize({ capabilities: {} })
  await syncing
  await waiting
  expect(ready).toHaveBeenCalledWith(true)
  session.dispose()
})

test('a newer source revision cancels waiting requests for the old source', async () => {
  const { session, workspace, document, initialize } = fixture()
  const first = session.syncDocument({ workspace, document })
  const waiting = session.whenDocumentReady(document)
  const next = { ...document, version: document.version + 1, text: '#text' }
  const second = session.syncDocument({ workspace, document: next })
  await expect(waiting).resolves.toBe(false)
  initialize({ capabilities: {} })
  await Promise.all([first, second])
  await expect(session.whenDocumentReady(document)).resolves.toBe(false)
  await expect(session.whenDocumentReady(next)).resolves.toBe(true)
  session.dispose()
})

test('disposing during initialization releases requests without opening a stale document', async () => {
  const { session, workspace, document, initialize, api } = fixture()
  const syncing = session.syncDocument({ workspace, document })
  const waiting = session.whenDocumentReady(document)
  session.dispose()
  await expect(waiting).resolves.toBe(false)
  initialize({ capabilities: {} })
  await syncing
  expect(vi.mocked(api.notify).mock.calls.some(([message]) => message.method === 'textDocument/didOpen')).toBe(false)
})
