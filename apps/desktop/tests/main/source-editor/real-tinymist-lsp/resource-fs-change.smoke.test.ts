import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'

import {
  applyLspTextEdits,
  extractColorPresentationLabels,
  extractCompletionLabels,
  extractDefinitionUris,
  extractDocumentColorRanges,
  extractDocumentHighlightRanges,
  extractDocumentLinkTargets,
  extractDocumentSymbolNames,
  extractFoldingRangeLinePairs,
  extractHoverText,
  extractInlayHintLabels,
  extractPrepareRenamePlaceholder,
  extractReferenceUris,
  extractSelectionRangeDepths,
  extractSemanticTokenData,
  extractSemanticTokenDataOrEdits,
  extractSemanticTokenResultId,
  extractSignatureLabels,
  extractWorkspaceEditNewTexts,
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout,
  waitForPublishedDiagnostics
} from './helpers'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist LSP resource fsChange smoke', () => {
  test(
    'uses tinymist fsChange resources to clear missing resource diagnostics',
    async () => {
      const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-tinymist-resource-'))
      const mainFilePath = join(rootPath, 'main.typ')
      const mainSource = '= Resource\n#read("data.txt")\n'
      writeFileSync(mainFilePath, mainSource)

      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

      try {
        const rootUri = pathToFileURL(`${rootPath}/`).href
        const mainUri = pathToFileURL(mainFilePath).href
        const resourceUri = pathToFileURL(join(rootPath, 'data.txt')).href
        await initializeSmokeLanguageServer({ transport, rootPath, rootUri })

        const missingDiagnosticsPromise = waitForPublishedDiagnostics({
          transport,
          uri: mainUri,
          predicate: (diagnostics) => diagnostics.length > 0,
          label: 'missing resource diagnostics'
        })
        await transport.notify('textDocument/didOpen', {
          textDocument: {
            uri: mainUri,
            languageId: 'typst',
            version: 1,
            text: mainSource
          }
        })
        const missingDiagnostics = await missingDiagnosticsPromise
        expect(missingDiagnostics.map((diagnostic) => diagnostic.message).join('\n')).toMatch(
          /data\.txt|not found|missing|cannot|failed/iu
        )

        const clearedDiagnosticsPromise = waitForPublishedDiagnostics({
          transport,
          uri: mainUri,
          predicate: (diagnostics) => diagnostics.length === 0,
          label: 'resource fsChange cleared diagnostics'
        })
        await requestWithTimeout(
          transport.request('tinymist/fsChange', {
            inserts: [
              {
                uri: resourceUri,
                content: {
                  type: 'ok',
                  content: Buffer.from('resource OK\n', 'utf8').toString('base64')
                }
              }
            ],
            removes: [],
            isSync: false
          }),
          'tinymist/fsChange resource insert'
        )
        const clearedDiagnostics = await clearedDiagnosticsPromise
        expect(clearedDiagnostics).toEqual([])
      } finally {
        stopRequests()
        transport.dispose()
        rmSync(rootPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})
