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

smoke('real Tinymist LSP diagnostics smoke', () => {
  test(
    'publishes and clears diagnostics for real Typst source changes',
    async () => {
      const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-tinymist-diag-'))
      const mainFilePath = join(rootPath, 'main.typ')
      const brokenSource = '= Diagnostics\n#let broken = (\n'
      const fixedSource = '= Diagnostics\n#let fixed = 1\n#fixed\n'
      writeFileSync(mainFilePath, brokenSource)

      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

      try {
        const rootUri = pathToFileURL(`${rootPath}/`).href
        const mainUri = pathToFileURL(mainFilePath).href
        await initializeSmokeLanguageServer({ transport, rootPath, rootUri })
        const brokenDiagnosticsPromise = waitForPublishedDiagnostics({
          transport,
          uri: mainUri,
          predicate: (diagnostics) => diagnostics.length > 0,
          label: 'broken source diagnostics'
        })
        await transport.notify('textDocument/didOpen', {
          textDocument: {
            uri: mainUri,
            languageId: 'typst',
            version: 1,
            text: brokenSource
          }
        })
        const brokenDiagnostics = await brokenDiagnosticsPromise
        expect(brokenDiagnostics.map((diagnostic) => diagnostic.message).join('\n')).toMatch(
          /delimiter|expected|invalid|syntax|unclosed/iu
        )

        const fixedDiagnosticsPromise = waitForPublishedDiagnostics({
          transport,
          uri: mainUri,
          predicate: (diagnostics) => diagnostics.length === 0,
          label: 'fixed source diagnostics'
        })
        await transport.notify('textDocument/didChange', {
          textDocument: {
            uri: mainUri,
            version: 2
          },
          contentChanges: [{ text: fixedSource }]
        })
        const fixedDiagnostics = await fixedDiagnosticsPromise
        expect(fixedDiagnostics).toEqual([])
      } finally {
        stopRequests()
        transport.dispose()
        rmSync(rootPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})
