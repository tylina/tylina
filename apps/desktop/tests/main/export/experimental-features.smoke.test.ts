import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistLspTransport } from '@tylina/node-runtime/lsp-transport'
import { createSourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { createDefaultTinymistLspProcessOptions } from '../../../src/main/source-editor/process-options'
import { handleTinymistSmokeServerRequest } from '../source-editor/real-tinymist-lsp/helpers'

const smoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1' ? test : test.skip
smoke.each([['html', 'html.elem'], ['a11y-extras', 'pdf.table-summary']] as const)('%s reaches real Tinymist and can be disabled without reopening the session', async (feature, probe) => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-html-feature-'))
  const mainFilePath = join(rootPath, 'main.typ')
  const source = `#let probe = ${probe}\n= Experimental feature\n\nCurrent document.`
  await writeFile(mainFilePath, source)
  const transport = createTinymistLspTransport({ process: createDefaultTinymistLspProcessOptions() })
  const stop = transport.onRequest(handleTinymistSmokeServerRequest)
  const session = createSourceEditorLanguageServiceSession({ api: {
    request: ({ method, params }) => transport.request(method, params),
    notify: ({ method, params }) => transport.notify(method, params),
    onNotification: handler => transport.onNotification(message => { if (typeof message.method === 'string') handler({ method: message.method, params: message.params }) }),
    cancelRequest: async () => {}
  } })
  const workspace = createWorkspaceState({ rootPath, mainFilePath, rootAccess: 'filesystem',
    files: { [mainFilePath]: source } })
  const exportPdf = () => session.exportDocument({ workspace, command: 'tinymist.exportPdf', options: {} })
  try {
    await expect(exportPdf()).rejects.toThrow()
    workspace.experimentalFeatures = [feature]
    const result = await exportPdf() as { data: string }
    expect(Buffer.from(result.data, 'base64').subarray(0, 5).toString()).toBe('%PDF-')
    workspace.experimentalFeatures = []
    await expect(exportPdf()).rejects.toThrow()
  } finally { session.dispose(); stop(); transport.dispose(); await rm(rootPath, { recursive: true, force: true }) }
}, 45_000)
