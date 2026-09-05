import { describe, expect, test } from 'vitest'

import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'
import { normalizeSymbolResource } from '../../../../../../packages/editor/src/symbols/model'
import {
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout
} from './helpers'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist LSP Draft path smoke', () => {
  test(
    'pins a Windows-compatible untitled Draft path and loads symbol resources',
    async () => {
      const draftId = '20260725-212813'
      const rootPath = `/drafts/${draftId}`
      const rootUri = `untitled:///drafts/${draftId}`
      const mainPath = `/untitled/drafts/${draftId}/main.typ`
      const mainUri = `untitled:///drafts/${draftId}/main.typ`
      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

      try {
        await initializeSmokeLanguageServer({ transport, rootPath, rootUri })
        await transport.notify('textDocument/didOpen', {
          textDocument: {
            uri: mainUri,
            languageId: 'typst',
            version: 1,
            text: '= Windows Draft\n$alpha$\n'
          }
        })
        await requestWithTimeout(
          transport.request('workspace/executeCommand', {
            command: 'tinymist.pinMain',
            arguments: [mainPath]
          }),
          'pin Windows Draft main'
        )
        const symbols = await requestWithTimeout(
          transport.request('workspace/executeCommand', {
            command: 'tinymist.getResources',
            arguments: ['/symbols']
          }),
          'load symbol resources for Windows Draft'
        )

        const normalizedSymbols = normalizeSymbolResource(symbols)
        expect(normalizedSymbols.length).toBeGreaterThan(0)
        expect(normalizedSymbols.some((symbol) => symbol.glyph?.includes('<svg'))).toBe(true)
      } finally {
        stopRequests()
        transport.dispose()
      }
    },
    60_000
  )
})
