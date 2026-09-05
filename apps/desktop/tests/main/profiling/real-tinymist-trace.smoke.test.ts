import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'

import { createProfilingTraceService } from '../../../src/main/profiling/trace-service'
import { createDefaultTinymistLspProcessOptions } from '../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'
import {
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout
} from '../source-editor/real-tinymist-lsp/helpers'

const smoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1' ? describe : describe.skip

smoke('real Tinymist profiling trace', () => {
  test('loads the trace from Tinymist loopback transport', async () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-profiling-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const source = '= Profiling\n\n#rect(width: 10pt, height: 10pt)\n'
    writeFileSync(mainFilePath, source)

    const transport = createTinymistLspTransport({
      process: createDefaultTinymistLspProcessOptions()
    })
    const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)

    try {
      const rootUri = pathToFileURL(`${rootPath}/`).href
      const mainUri = pathToFileURL(mainFilePath).href
      await initializeSmokeLanguageServer({ transport, rootPath, rootUri })
      await transport.notify('textDocument/didOpen', {
        textDocument: {
          uri: mainUri,
          languageId: 'typst',
          version: 1,
          text: source
        }
      })

      const report = await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.getDocumentTrace',
          arguments: [mainFilePath]
        }),
        'profiling trace'
      )
      const tracingUrl = readTracingUrl(report)
      const buffer = await createProfilingTraceService().loadTrace({ url: tracingUrl })
      const trace = JSON.parse(new TextDecoder().decode(buffer))

      expect(Array.isArray(trace)).toBe(true)
      expect(trace.length).toBeGreaterThan(0)
    } finally {
      stopRequests()
      transport.dispose()
      rmSync(rootPath, { recursive: true, force: true })
    }
  }, 45_000)
})

function readTracingUrl(value: unknown): string {
  if (!isRecord(value) || !Array.isArray(value.messages)) {
    throw new Error('Tinymist returned an invalid profiling report')
  }
  for (const message of value.messages) {
    if (!isRecord(message) || message.id !== 0 || !isRecord(message.result)) continue
    if (typeof message.result.tracingUrl === 'string') return message.result.tracingUrl
  }
  throw new Error('Tinymist returned no profiling trace URL')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
