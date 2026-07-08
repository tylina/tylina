import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  createTinymistClientConfiguration,
  createTinymistWorkspaceConfigurationResponse
} from '../../../src/shared/tinymist-client-config'
import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport,
  type LspJsonRpcMessage,
  type TinymistLspTransport
} from '../../../src/main/source-editor/lsp-transport'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist LSP smoke', () => {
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
        const rootUri = pathToFileURL(`${rootPath}/`).href
        const mainUri = pathToFileURL(mainFilePath).href
        const depUri = pathToFileURL(depFilePath).href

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
        expect(extractDocumentLinkTargets(documentLinks)).toContain(depUri)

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
        expect(extractDefinitionUris(definition)).toContain(depUri)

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
        expect(extractReferenceUris(references)).toEqual(
          expect.arrayContaining([mainUri, depUri])
        )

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

interface SmokeDiagnostic {
  message: string
  severity?: number
  range?: unknown
}

async function initializeSmokeLanguageServer({
  transport,
  rootPath,
  rootUri
}: {
  transport: TinymistLspTransport
  rootPath: string
  rootUri: string
}): Promise<unknown> {
  const result = await requestWithTimeout(
    transport.request('initialize', {
      processId: null,
      rootPath,
      rootUri,
      capabilities: {
        textDocument: {
          codeAction: {},
          completion: {},
          definition: {
            dynamicRegistration: false,
            linkSupport: true
          },
          documentSymbol: {
            dynamicRegistration: false,
            hierarchicalDocumentSymbolSupport: true,
            labelSupport: true,
            symbolKind: {
              valueSet: [
                1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
                18, 19, 20, 21, 22, 23, 24, 25, 26
              ]
            },
            tagSupport: {
              valueSet: [1]
            }
          },
          documentHighlight: {
            dynamicRegistration: false
          },
          documentLink: {
            dynamicRegistration: false,
            tooltipSupport: true
          },
          foldingRange: {
            dynamicRegistration: false,
            rangeLimit: 5000,
            lineFoldingOnly: false,
            foldingRangeKind: {
              valueSet: ['comment', 'imports', 'region']
            }
          },
          formatting: {
            dynamicRegistration: false
          },
          hover: {},
          publishDiagnostics: {},
          rangeFormatting: {
            dynamicRegistration: false
          },
          references: {
            dynamicRegistration: false
          },
          rename: {
            dynamicRegistration: false,
            prepareSupport: true
          },
          selectionRange: {
            dynamicRegistration: false
          },
          signatureHelp: {
            dynamicRegistration: false
          },
          semanticTokens: {
            dynamicRegistration: false,
            tokenTypes: [
              'comment',
              'string',
              'keyword',
              'operator',
              'number',
              'function',
              'decorator',
              'type',
              'namespace',
              'bool',
              'punct',
              'escape',
              'link',
              'raw',
              'label',
              'ref',
              'heading',
              'marker',
              'term',
              'delim',
              'pol',
              'error',
              'text'
            ],
            tokenModifiers: [
              'strong',
              'emph',
              'math',
              'readonly',
              'static',
              'defaultLibrary'
            ],
            formats: ['relative'],
            requests: {
              full: {
                delta: true
              },
              range: false
            },
            multilineTokenSupport: false,
            overlappingTokenSupport: false
          },
          synchronization: {}
        },
        workspace: {
          configuration: true,
          workspaceFolders: true
        }
      },
      initializationOptions: createTinymistClientConfiguration(),
      workspaceFolders: [{ uri: rootUri, name: 'tylina-real-tinymist-lsp' }]
    }),
    'initialize'
  )
  await transport.notify('initialized', {})
  return result
}

function handleTinymistSmokeServerRequest(request: LspJsonRpcMessage): unknown {
  if (request.method === 'workspace/configuration') {
    return createTinymistWorkspaceConfigurationResponse(request.params)
  }

  return null
}

async function requestWithTimeout<T>(request: Promise<T>, label: string): Promise<T> {
  let timeoutId: NodeJS.Timeout | null = null
  try {
    return await Promise.race([
      request,
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Timed out waiting for real Tinymist LSP ${label}`))
        }, 30_000)
      })
    ])
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId)
    }
  }
}

function waitForPublishedDiagnostics({
  transport,
  uri,
  predicate,
  label
}: {
  transport: TinymistLspTransport
  uri: string
  predicate: (diagnostics: SmokeDiagnostic[]) => boolean
  label: string
}): Promise<SmokeDiagnostic[]> {
  return new Promise((resolve, reject) => {
    let lastDiagnostics: SmokeDiagnostic[] | null = null
    let unsubscribe = (): void => {}
    const timeoutId = setTimeout(() => {
      unsubscribe()
      reject(
        new Error(
          `Timed out waiting for real Tinymist LSP ${label}; last diagnostics: ${JSON.stringify(
            lastDiagnostics
          )}`
        )
      )
    }, 30_000)
    unsubscribe = transport.onNotification((notification) => {
      if (notification.method !== 'textDocument/publishDiagnostics') {
        return
      }
      const params = notification.params as { uri?: unknown; diagnostics?: unknown }
      if (params.uri !== uri || !Array.isArray(params.diagnostics)) {
        return
      }

      lastDiagnostics = params.diagnostics as SmokeDiagnostic[]
      if (!predicate(lastDiagnostics)) {
        return
      }

      clearTimeout(timeoutId)
      unsubscribe()
      resolve(lastDiagnostics)
    })
  })
}

function extractCompletionLabels(response: unknown): string[] {
  const items = Array.isArray(response)
    ? response
    : Array.isArray((response as { items?: unknown })?.items)
      ? (response as { items: unknown[] }).items
      : []

  return items
    .map((item) => (item as { label?: unknown }).label)
    .filter((label): label is string => typeof label === 'string')
}

function extractHoverText(response: unknown): string {
  const contents = (response as { contents?: unknown })?.contents
  if (typeof contents === 'string') {
    return contents
  }
  if (Array.isArray(contents)) {
    return contents.map(extractMarkedStringText).join('\n')
  }
  if (contents && typeof contents === 'object' && 'value' in contents) {
    return String((contents as { value: unknown }).value)
  }
  return ''
}

function extractSignatureLabels(response: unknown): string[] {
  if (typeof response !== 'object' || response === null) {
    return []
  }

  const signatures = (response as { signatures?: unknown }).signatures
  if (!Array.isArray(signatures)) {
    return []
  }

  return signatures.flatMap((signature) => {
    if (typeof signature !== 'object' || signature === null) {
      return []
    }

    const label = (signature as { label?: unknown }).label
    return typeof label === 'string' ? [label] : []
  })
}

function extractDocumentHighlightRanges(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((highlight) => {
    if (
      typeof highlight !== 'object' ||
      highlight === null ||
      typeof (highlight as { range?: unknown }).range !== 'object' ||
      (highlight as { range?: unknown }).range === null
    ) {
      return []
    }

    const range = (highlight as { range: { start?: unknown; end?: unknown } }).range
    if (
      typeof range.start !== 'object' ||
      range.start === null ||
      typeof range.end !== 'object' ||
      range.end === null
    ) {
      return []
    }

    const start = range.start as { line?: unknown; character?: unknown }
    const end = range.end as { line?: unknown; character?: unknown }
    return typeof start.line === 'number' &&
      typeof start.character === 'number' &&
      typeof end.line === 'number' &&
      typeof end.character === 'number'
      ? [`${start.line}:${start.character}-${end.line}:${end.character}`]
      : []
  })
}

function extractDocumentLinkTargets(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((link) => {
    if (typeof link !== 'object' || link === null) {
      return []
    }

    const target = (link as { target?: unknown }).target
    return typeof target === 'string' ? [target] : []
  })
}

function extractFoldingRangeLinePairs(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((range) => {
    if (typeof range !== 'object' || range === null) {
      return []
    }

    const startLine = (range as { startLine?: unknown }).startLine
    const endLine = (range as { endLine?: unknown }).endLine
    return typeof startLine === 'number' && typeof endLine === 'number'
      ? [`${startLine}-${endLine}`]
      : []
  })
}

function extractDocumentColorRanges(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((info) => {
    if (typeof info !== 'object' || info === null) {
      return []
    }

    const range = (info as { range?: unknown }).range
    if (typeof range !== 'object' || range === null) {
      return []
    }

    const start = (range as { start?: unknown }).start
    const end = (range as { end?: unknown }).end
    if (
      typeof start !== 'object' ||
      start === null ||
      typeof end !== 'object' ||
      end === null
    ) {
      return []
    }

    const startLine = (start as { line?: unknown }).line
    const startCharacter = (start as { character?: unknown }).character
    const endLine = (end as { line?: unknown }).line
    const endCharacter = (end as { character?: unknown }).character
    return typeof startLine === 'number' &&
      typeof startCharacter === 'number' &&
      typeof endLine === 'number' &&
      typeof endCharacter === 'number'
      ? [`${startLine}:${startCharacter}-${endLine}:${endCharacter}`]
      : []
  })
}

function extractColorPresentationLabels(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((presentation) => {
    if (typeof presentation !== 'object' || presentation === null) {
      return []
    }

    const label = (presentation as { label?: unknown }).label
    return typeof label === 'string' ? [label] : []
  })
}

function extractInlayHintLabels(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((hint) => {
    if (typeof hint !== 'object' || hint === null) {
      return []
    }

    const label = (hint as { label?: unknown }).label
    if (typeof label === 'string') {
      return [label]
    }

    if (!Array.isArray(label)) {
      return []
    }

    return label.flatMap((part) => {
      if (typeof part !== 'object' || part === null) {
        return []
      }

      const value = (part as { value?: unknown }).value
      return typeof value === 'string' ? [value] : []
    })
  })
}

function extractSemanticTokenData(response: unknown): number[] {
  if (
    typeof response === 'object' &&
    response !== null &&
    Array.isArray((response as { data?: unknown }).data)
  ) {
    return (response as { data: unknown[] }).data.filter(
      (token): token is number => typeof token === 'number'
    )
  }

  return []
}

function extractSemanticTokenResultId(response: unknown): string | undefined {
  if (typeof response === 'object' && response !== null) {
    const resultId = (response as { resultId?: unknown }).resultId
    return typeof resultId === 'string' ? resultId : undefined
  }

  return undefined
}

function extractSemanticTokenDataOrEdits(response: unknown): unknown[] {
  const fullData = extractSemanticTokenData(response)
  if (fullData.length > 0) {
    return fullData
  }

  if (
    typeof response === 'object' &&
    response !== null &&
    Array.isArray((response as { edits?: unknown }).edits)
  ) {
    return (response as { edits: unknown[] }).edits
  }

  return []
}

function extractDefinitionUris(response: unknown): string[] {
  const definitions =
    response === null || response === undefined ? [] : Array.isArray(response) ? response : [response]

  return definitions.flatMap((definition) => {
    if (typeof definition !== 'object' || definition === null) {
      return []
    }

    const targetUri = (definition as { targetUri?: unknown }).targetUri
    if (typeof targetUri === 'string') {
      return [targetUri]
    }

    const uri = (definition as { uri?: unknown }).uri
    return typeof uri === 'string' ? [uri] : []
  })
}

function extractReferenceUris(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((reference) => {
    if (typeof reference !== 'object' || reference === null) {
      return []
    }

    const uri = (reference as { uri?: unknown }).uri
    return typeof uri === 'string' ? [uri] : []
  })
}

function extractDocumentSymbolNames(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap(extractDocumentSymbolName)
}

function extractDocumentSymbolName(symbol: unknown): string[] {
  if (typeof symbol !== 'object' || symbol === null) {
    return []
  }

  const name = (symbol as { name?: unknown }).name
  const children = (symbol as { children?: unknown }).children
  return [
    ...(typeof name === 'string' ? [name] : []),
    ...(Array.isArray(children) ? children.flatMap(extractDocumentSymbolName) : [])
  ]
}

function extractSelectionRangeDepths(response: unknown): number[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.map(extractSelectionRangeDepth)
}

function extractSelectionRangeDepth(range: unknown): number {
  let depth = 0
  let current = range
  while (typeof current === 'object' && current !== null && 'range' in current) {
    depth += 1
    current = (current as { parent?: unknown }).parent
  }
  return depth
}

function extractPrepareRenamePlaceholder(response: unknown): string {
  if (typeof response !== 'object' || response === null) {
    return ''
  }

  const placeholder = (response as { placeholder?: unknown }).placeholder
  return typeof placeholder === 'string' ? placeholder : ''
}

function extractWorkspaceEditNewTexts(response: unknown): string[] {
  if (typeof response !== 'object' || response === null) {
    return []
  }

  const edit = response as {
    changes?: unknown
    documentChanges?: unknown
  }
  const changedTexts =
    typeof edit.changes === 'object' && edit.changes !== null
      ? Object.values(edit.changes as Record<string, unknown>).flatMap(extractTextEditNewTexts)
      : []
  const documentChangedTexts = Array.isArray(edit.documentChanges)
    ? edit.documentChanges.flatMap((documentChange) => {
        if (typeof documentChange !== 'object' || documentChange === null) {
          return []
        }
        return extractTextEditNewTexts((documentChange as { edits?: unknown }).edits)
      })
    : []

  return [...changedTexts, ...documentChangedTexts]
}

function extractTextEditNewTexts(edits: unknown): string[] {
  if (!Array.isArray(edits)) {
    return []
  }

  return edits.flatMap((edit) => {
    if (typeof edit !== 'object' || edit === null) {
      return []
    }

    const newText = (edit as { newText?: unknown }).newText
    return typeof newText === 'string' ? [newText] : []
  })
}

function applyLspTextEdits(source: string, edits: unknown): string {
  if (!Array.isArray(edits)) {
    return source
  }

  return edits
    .flatMap((edit) => {
      if (typeof edit !== 'object' || edit === null) {
        return []
      }
      const textEdit = edit as { newText?: unknown; range?: unknown }
      const range = textEdit.range
      if (typeof textEdit.newText !== 'string' || typeof range !== 'object' || range === null) {
        return []
      }
      const typedRange = range as { start?: unknown; end?: unknown }
      const start = lspPositionToStringIndex(source, typedRange.start)
      const end = lspPositionToStringIndex(source, typedRange.end)
      return start <= end ? [{ start, end, newText: textEdit.newText }] : []
    })
    .sort((left, right) => right.start - left.start || right.end - left.end)
    .reduce(
      (currentSource, edit) =>
        currentSource.slice(0, edit.start) + edit.newText + currentSource.slice(edit.end),
      source
    )
}

function lspPositionToStringIndex(source: string, position: unknown): number {
  if (typeof position !== 'object' || position === null) {
    return source.length
  }

  const line = (position as { line?: unknown }).line
  const character = (position as { character?: unknown }).character
  if (
    typeof line !== 'number' ||
    typeof character !== 'number' ||
    !Number.isInteger(line) ||
    !Number.isInteger(character)
  ) {
    return source.length
  }

  let lineStart = 0
  for (let currentLine = 0; currentLine < line; currentLine += 1) {
    const nextLineBreak = source.indexOf('\n', lineStart)
    if (nextLineBreak === -1) {
      return source.length
    }
    lineStart = nextLineBreak + 1
  }

  const lineEnd = source.indexOf('\n', lineStart)
  return Math.min(lineStart + character, lineEnd === -1 ? source.length : lineEnd)
}

function extractMarkedStringText(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (value && typeof value === 'object' && 'value' in value) {
    return String((value as { value: unknown }).value)
  }
  return ''
}
