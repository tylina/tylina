import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport
} from '../../../../src/main/source-editor/lsp-transport'
import { createSlideConstructorCandidates } from '../../../../src/renderer/src/document/slides-constructor-discovery'
import { createSourceEditorFileUri } from '../../../../src/renderer/src/source-editor/uri'
import {
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout
} from './helpers'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist slide constructor completion smoke', () => {
  test('returns the document function for semantic content-body probing', async () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-slide-completion-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const probeFilePath = join(rootPath, '.tylina-slide-completion.typ')
    const mainSource = readFileSync(
      new URL('../../../fixtures/performance/touying.typ', import.meta.url),
      'utf8'
    )
    const probeSource = `${mainSource}#none`
    const probeLine = mainSource.split('\n').length - 1
    writeFileSync(mainFilePath, mainSource)
    const transport = createTinymistLspTransport({
      process: createDefaultTinymistLspProcessOptions()
    })
    const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

    try {
      const rootUri = createSourceEditorFileUri(rootPath)
      const mainUri = createSourceEditorFileUri(mainFilePath)
      const probeUri = createSourceEditorFileUri(probeFilePath)
      await initializeSmokeLanguageServer({ transport, rootPath, rootUri })
      await transport.notify('textDocument/didOpen', {
        textDocument: {
          uri: mainUri,
          languageId: 'typst',
          version: 1,
          text: mainSource
        }
      })
      await transport.notify('textDocument/didOpen', {
        textDocument: {
          uri: probeUri,
          languageId: 'typst',
          version: 1,
          text: probeSource
        }
      })
      await requestWithTimeout(transport.request('workspace/executeCommand', {
        command: 'tinymist.pinMain',
        arguments: [mainFilePath]
      }), 'pin slide completion main')
      const response = await requestWithTimeout(
        transport.request('textDocument/completion', {
          textDocument: { uri: probeUri },
          position: { line: probeLine, character: 1 },
          context: { triggerKind: 2, triggerCharacter: '#' }
        }),
        'request slide constructor completion'
      )
      expect(createSlideConstructorCandidates(response)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            insertText: 'canvas(${1:})',
            insertTextFormat: 'snippet'
          })
        ])
      )
    } finally {
      stopRequests()
      transport.dispose()
      rmSync(rootPath, { recursive: true, force: true })
    }
  }, 60_000)
})
