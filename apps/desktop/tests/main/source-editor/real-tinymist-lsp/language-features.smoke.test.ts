import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'
import {
  createSourceEditorFileUri,
  isSameMonacoSourceEditorUri
} from '../../../../../../packages/editor/src/source-editor/uri'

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

smoke('real Tinymist LSP language features smoke', () => {
  test(
    'initializes real tinymist, opens main and imported Typst files, and answers completion/hover/signatureHelp/documentHighlight/documentLink/foldingRange/documentColor/colorPresentation/inlayHint/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction/semanticTokens',
    async () => {
      const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-tinymist-lsp-'))
      const mainFilePath = join(rootPath, 'main.typ')
      const depFilePath = join(rootPath, 'dep.typ')
      const mainSource =
        '#set heading(numbering: "1.")\n' +
        '#import "dep.typ": alpha\n' +
        '= 中文 Main <main-label>\n' +
        '@main-label\n' +
        '#alpha\n' +
        '#read("dep.typ")\n' +
        '#rect(fill: rgb("#336699"))\n' +
        '#let f(x, y) = x + y\n' +
        '#f(1, 2)\n'
      const depSource =
        '#let alpha=1\n#rect(width: 1pt)\n#alpha\n#for i in range(0) {\n  break\n}\n'
      writeFileSync(mainFilePath, mainSource)
      writeFileSync(depFilePath, depSource)

      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

      try {
        const rootUri = createSourceEditorFileUri(rootPath)
        const mainUri = createSourceEditorFileUri(mainFilePath)
        const depUri = createSourceEditorFileUri(depFilePath)

        const initializeResult = await initializeSmokeLanguageServer({
          transport,
          rootPath,
          rootUri
        })
        expect(initializeResult).toMatchObject({
          serverInfo: {
            name: 'tinymist'
          }
        })

        const wordMetricsPromise = waitForTinymistWordMetrics(transport)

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
            uri: depUri,
            languageId: 'typst',
            version: 1,
            text: depSource
          }
        })

        await expect(wordMetricsPromise).resolves.toMatchObject({
          words: expect.any(Number),
          chars: expect.any(Number),
          spaces: expect.any(Number),
          cjkChars: expect.any(Number)
        })

        const completion = await requestWithTimeout(
          transport.request('textDocument/completion', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 },
            context: {
              triggerKind: 1
            }
          }),
          'textDocument/completion'
        )
        expect(extractCompletionLabels(completion)).toContain('alpha')

        const hover = await requestWithTimeout(
          transport.request('textDocument/hover', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 }
          }),
          'textDocument/hover'
        )
        expect(extractHoverText(hover).trim()).not.toHaveLength(0)

        const signatureHelp = await requestWithTimeout(
          transport.request('textDocument/signatureHelp', {
            textDocument: { uri: depUri },
            position: { line: 1, character: '#rect('.length }
          }),
          'textDocument/signatureHelp'
        )
        expect(extractSignatureLabels(signatureHelp).join('\n')).toContain('rect')

        const documentHighlights = await requestWithTimeout(
          transport.request('textDocument/documentHighlight', {
            textDocument: { uri: depUri },
            position: { line: 4, character: 3 }
          }),
          'textDocument/documentHighlight'
        )
        expect(extractDocumentHighlightRanges(documentHighlights)).toEqual(
          expect.arrayContaining(['3:0-3:4', '4:2-4:7'])
        )

        const documentLinks = await requestWithTimeout(
          transport.request('textDocument/documentLink', {
            textDocument: { uri: mainUri }
          }),
          'textDocument/documentLink'
        )
        expect(extractDocumentLinkTargets(documentLinks).some(
          (uri) => isSameMonacoSourceEditorUri(uri, depUri)
        )).toBe(true)

        const foldingRanges = await requestWithTimeout(
          transport.request('textDocument/foldingRange', {
            textDocument: { uri: depUri }
          }),
          'textDocument/foldingRange'
        )
        expect(extractFoldingRangeLinePairs(foldingRanges)).toContain('3-5')

        const documentColors = await requestWithTimeout(
          transport.request('textDocument/documentColor', {
            textDocument: { uri: mainUri }
          }),
          'textDocument/documentColor'
        )
        expect(extractDocumentColorRanges(documentColors)).toContain('6:12-6:26')

        const colorPresentations = await requestWithTimeout(
          transport.request('textDocument/colorPresentation', {
            textDocument: { uri: mainUri },
            color: {
              red: 0.2,
              green: 0.4,
              blue: 0.6,
              alpha: 1
            },
            range: {
              start: { line: 6, character: '#rect(fill: '.length },
              end: { line: 6, character: '#rect(fill: rgb("#336699")'.length }
            }
          }),
          'textDocument/colorPresentation'
        )
        expect(extractColorPresentationLabels(colorPresentations).join('\n')).toContain('rgb')

        const inlayHints = await requestWithTimeout(
          transport.request('textDocument/inlayHint', {
            textDocument: { uri: mainUri },
            range: {
              start: { line: 0, character: 0 },
              end: { line: 9, character: 0 }
            }
          }),
          'textDocument/inlayHint'
        )
        expect(extractInlayHintLabels(inlayHints)).toEqual(expect.arrayContaining(['x:', 'y:']))

        const definition = await requestWithTimeout(
          transport.request('textDocument/definition', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 }
          }),
          'textDocument/definition'
        )
        expect(extractDefinitionUris(definition).some(
          (uri) => isSameMonacoSourceEditorUri(uri, depUri)
        )).toBe(true)

        const references = await requestWithTimeout(
          transport.request('textDocument/references', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 },
            context: {
              includeDeclaration: true
            }
          }),
          'textDocument/references'
        )
        const referenceUris = extractReferenceUris(references)
        expect([mainUri, depUri].every((expectedUri) =>
          referenceUris.some((uri) => isSameMonacoSourceEditorUri(uri, expectedUri))
        )).toBe(true)

        const mainSymbols = await requestWithTimeout(
          transport.request('textDocument/documentSymbol', {
            textDocument: { uri: mainUri }
          }),
          'textDocument/documentSymbol main'
        )
        expect(extractDocumentSymbolNames(mainSymbols)).toContain('中文 Main')

        const depSymbols = await requestWithTimeout(
          transport.request('textDocument/documentSymbol', {
            textDocument: { uri: depUri }
          }),
          'textDocument/documentSymbol dep'
        )
        expect(extractDocumentSymbolNames(depSymbols)).toContain('alpha')

        const selectionRanges = await requestWithTimeout(
          transport.request('textDocument/selectionRange', {
            textDocument: { uri: mainUri },
            positions: [
              { line: 2, character: 4 },
              { line: 4, character: 2 }
            ]
          }),
          'textDocument/selectionRange'
        )
        expect(extractSelectionRangeDepths(selectionRanges).length).toBe(2)
        expect(extractSelectionRangeDepths(selectionRanges).some((depth) => depth > 1)).toBe(true)

        const prepareRename = await requestWithTimeout(
          transport.request('textDocument/prepareRename', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 }
          }),
          'textDocument/prepareRename'
        )
        expect(extractPrepareRenamePlaceholder(prepareRename)).toBe('alpha')

        const rename = await requestWithTimeout(
          transport.request('textDocument/rename', {
            textDocument: { uri: mainUri },
            position: { line: 4, character: 2 },
            newName: 'beta'
          }),
          'textDocument/rename'
        )
        expect(extractWorkspaceEditNewTexts(rename)).toContain('beta')

        const formatting = await requestWithTimeout(
          transport.request('textDocument/formatting', {
            textDocument: { uri: depUri },
            options: {
              tabSize: 2,
              insertSpaces: true
            }
          }),
          'textDocument/formatting'
        )
        expect(applyLspTextEdits(depSource, formatting)).toContain('#let alpha = 1')

        const rangeFormatting = await requestWithTimeout(
          transport.request('textDocument/rangeFormatting', {
            textDocument: { uri: depUri },
            range: {
              start: { line: 0, character: 0 },
              end: { line: 0, character: '#let alpha=1'.length }
            },
            options: {
              tabSize: 2,
              insertSpaces: true
            }
          }),
          'textDocument/rangeFormatting'
        )
        expect(rangeFormatting === null || Array.isArray(rangeFormatting)).toBe(true)

        const codeActions = await requestWithTimeout(
          transport.request('textDocument/codeAction', {
            textDocument: { uri: mainUri },
            range: {
              start: { line: 3, character: 0 },
              end: { line: 3, character: '@main-label'.length }
            },
            context: {
              diagnostics: [],
              triggerKind: 1
            }
          }),
          'textDocument/codeAction'
        )
        expect(codeActions === null || Array.isArray(codeActions)).toBe(true)

        const semanticTokens = await requestWithTimeout(
          transport.request('textDocument/semanticTokens/full', {
            textDocument: { uri: mainUri }
          }),
          'textDocument/semanticTokens/full'
        )
        expect(extractSemanticTokenData(semanticTokens).length).toBeGreaterThan(0)

        const semanticTokenResultId = extractSemanticTokenResultId(semanticTokens)
        expect(semanticTokenResultId).toBeTypeOf('string')
        const changedMainSource = `${mainSource}#let gamma = 3\n#gamma\n`
        await transport.notify('textDocument/didChange', {
          textDocument: {
            uri: mainUri,
            version: 2
          },
          contentChanges: [{ text: changedMainSource }]
        })
        const semanticTokenDelta = await requestWithTimeout(
          transport.request('textDocument/semanticTokens/full/delta', {
            textDocument: { uri: mainUri },
            previousResultId: semanticTokenResultId
          }),
          'textDocument/semanticTokens/full/delta'
        )
        expect(extractSemanticTokenDataOrEdits(semanticTokenDelta).length).toBeGreaterThan(0)
      } finally {
        stopRequests()
        transport.dispose()
        rmSync(rootPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})

function waitForTinymistWordMetrics(
  transport: ReturnType<typeof createTinymistLspTransport>
): Promise<Record<string, number>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stop()
      reject(new Error('Timed out waiting for real Tinymist word metrics'))
    }, 30_000)
    const stop = transport.onNotification((notification) => {
      if (
        notification.method !== 'tinymist/compileStatus' ||
        typeof notification.params !== 'object' ||
        notification.params === null
      ) {
        return
      }
      const wordsCount = (notification.params as { wordsCount?: unknown }).wordsCount
      if (typeof wordsCount !== 'object' || wordsCount === null) return
      clearTimeout(timeout)
      stop()
      resolve(wordsCount as Record<string, number>)
    })
  })
}
