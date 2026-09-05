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

smoke('real Tinymist LSP math completion smoke', () => {
  test(
    'keeps math symbol completions available while a typed prefix grows',
    async () => {
      const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-tinymist-completion-'))
      const mainFilePath = join(rootPath, 'main.typ')
      const mainUri = pathToFileURL(mainFilePath).href
      const source = '$ a $\n$ al $\n$ alph $\n'
      writeFileSync(mainFilePath, source)

      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

      try {
        const rootUri = pathToFileURL(`${rootPath}/`).href
        await initializeSmokeLanguageServer({
          transport,
          rootPath,
          rootUri
        })
        await transport.notify('textDocument/didOpen', {
          textDocument: {
            uri: mainUri,
            languageId: 'typst',
            version: 1,
            text: source
          }
        })

        for (const [line, character] of [
          [0, '$ a'.length],
          [1, '$ al'.length],
          [2, '$ alph'.length]
        ] as const) {
          const completion = await requestWithTimeout(
            transport.request('textDocument/completion', {
              textDocument: { uri: mainUri },
              position: { line, character },
              context: {
                triggerKind: 1
              }
            }),
            `textDocument/completion math prefix line ${line}`
          )
          expect(extractCompletionLabels(completion)).toContain('alpha')
        }
      } finally {
        stopRequests()
        transport.dispose()
        rmSync(rootPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})
