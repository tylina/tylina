import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import { createTinymistWorkspaceConfigurationResponse } from '../shared/tinymist-client-config'
import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport,
  type LspJsonRpcMessage
} from './source-editor-lsp-transport'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist LSP smoke', () => {
  test(
    'initializes real tinymist, opens main and imported Typst files, and answers completion/hover',
    async () => {
      const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-tinymist-lsp-'))
      const mainFilePath = join(rootPath, 'main.typ')
      const depFilePath = join(rootPath, 'dep.typ')
      const mainSource =
        '#set heading(numbering: "1.")\n' +
        '#import "dep.typ": alpha\n' +
        '= 中文 Main <main-label>\n' +
        '@main-label\n' +
        '#alpha\n'
      const depSource = '#let alpha = 1\n#alpha\n'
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

        const initializeResult = await requestWithTimeout(
          transport.request('initialize', {
            processId: null,
            rootPath,
            rootUri,
            capabilities: {
              textDocument: {
                completion: {},
                hover: {},
                publishDiagnostics: {},
                synchronization: {}
              },
              workspace: {
                configuration: true,
                workspaceFolders: true
              }
            },
            initializationOptions: {
              triggerSuggest: true,
              triggerParameterHints: true,
              triggerSuggestAndParameterHints: true,
              supportHtmlInMarkdown: true,
              supportClientCodelens: true,
              supportExtendedCodeAction: true,
              customizedShowDocument: true,
              delegateFsRequests: false
            },
            workspaceFolders: [{ uri: rootUri, name: 'tylina-real-tinymist-lsp' }]
          }),
          'initialize'
        )
        expect(initializeResult).toMatchObject({
          serverInfo: {
            name: 'tinymist'
          }
        })

        await transport.notify('initialized', {})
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
      } finally {
        stopRequests()
        transport.dispose()
        rmSync(rootPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})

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

function extractMarkedStringText(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (value && typeof value === 'object' && 'value' in value) {
    return String((value as { value: unknown }).value)
  }
  return ''
}
