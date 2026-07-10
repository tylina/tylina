import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport
} from '../../../src/main/source-editor/lsp-transport'
import { createExportFileService } from '../../../src/main/export/service'
import {
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout
} from '../source-editor/real-tinymist-lsp/helpers'

const smoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1' ? describe : describe.skip

smoke('real Tinymist export', () => {
  test('exports the current memory document to PDF data', async () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-real-export-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const diskSource = '= Disk source\n'
    const memorySource = '= Unsaved 中文 source\n\n$ x + y $\n'
    writeFileSync(mainFilePath, diskSource)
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
          text: memorySource
        }
      })
      await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.pinMain',
          arguments: [mainFilePath]
        }),
        'pin main for export'
      )

      const response = (await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.exportPdf',
          arguments: [mainFilePath, {}, { write: false, open: false }]
        }),
        'export PDF'
      )) as { data?: unknown }

      expect(typeof response.data).toBe('string')
      expect(Buffer.from(response.data as string, 'base64').subarray(0, 5).toString()).toBe(
        '%PDF-'
      )

      const pngResponse = (await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.exportPng',
          arguments: [mainFilePath, { ppi: 72 }, { write: false, open: false }]
        }),
        'inspect PNG export response'
      )) as { total_pages?: unknown; items?: Array<{ data?: unknown }> }
      expect(pngResponse.total_pages).toBe(1)
      expect(typeof pngResponse.items?.[0]?.data).toBe('string')
    } finally {
      stopRequests()
      transport.dispose()
      rmSync(rootPath, { recursive: true, force: true })
    }
  }, 45_000)

  test('exports an untitled draft through its real storage path', async () => {
    const applicationPath = mkdtempSync(join(tmpdir(), 'tylina-draft-export-'))
    const virtualWorkspace = createWorkspaceState({
      rootPath: '/drafts/export-smoke',
      mainFilePath: '/drafts/export-smoke/main.typ',
      files: {
        '/drafts/export-smoke/main.typ': '= Untitled 中文 draft\n'
      }
    })
    const workspace = await createExportFileService({
      draftsDirPath: join(applicationPath, 'drafts')
    }).resolveWorkspace({ workspace: virtualWorkspace })
    const rootPath = workspace.rootPath
    const mainFilePath = workspace.mainFilePath
    const rootUri = pathToFileURL(`${rootPath}/`).href
    const mainUri = pathToFileURL(mainFilePath).href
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
          text: workspace.files[mainFilePath]?.contents
        }
      })
      await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.pinMain',
          arguments: [mainFilePath]
        }),
        'pin untitled draft main'
      )
      const response = (await requestWithTimeout(
        transport.request('workspace/executeCommand', {
          command: 'tinymist.exportPdf',
          arguments: [mainFilePath, {}, { write: false, open: false }]
        }),
        'export untitled draft PDF'
      )) as { data?: unknown }

      expect(Buffer.from(response.data as string, 'base64').subarray(0, 5).toString()).toBe(
        '%PDF-'
      )
    } finally {
      stopRequests()
      transport.dispose()
      rmSync(applicationPath, { recursive: true, force: true })
    }
  }, 45_000)
})
