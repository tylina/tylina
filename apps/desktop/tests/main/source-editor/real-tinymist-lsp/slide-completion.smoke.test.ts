import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import {
  createTinymistSidecarClient,
  createTinymistSidecarProvider
} from '@tylina/document-intelligence/node'

import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'
import { createSlideConstructorCandidates } from '../../../../../../packages/editor/src/document/slides-constructor-discovery'
import { createSourceEditorFileUri } from '../../../../../../packages/editor/src/source-editor/uri'
import {
  handleTinymistSmokeServerRequest,
  initializeSmokeLanguageServer,
  requestWithTimeout
} from './helpers'
import { findRepoRootPath } from '../../../../../../tests/repo-root'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

smoke('real Tinymist slide constructor completion smoke', () => {
  test('returns a zero-argument title slide from the complex Touying deck', async () => {
    const candidates = await requestFixtureCandidates('touying-complex.typ')
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'title-slide',
          insertText: 'title-slide(${1:})',
          insertTextFormat: 'snippet'
        })
      ])
    )
  }, 60_000)

  test('returns a source-defined slide function from the benchmark deck', async () => {
    const candidates = await requestFixtureCandidates('touying.typ')
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'canvas-slide',
          insertText: 'canvas-slide(${1:})',
          insertTextFormat: 'snippet'
        })
      ])
    )
  }, 60_000)

  test('validates the real completion batch through the release sidecar', async () => {
    const candidates = await requestFixtureCandidates('touying.typ')
    const source = readFileSync(
      new URL('../../../fixtures/performance/touying.typ', import.meta.url),
      'utf8'
    )
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-slide-sidecar-'))
    const mainFilePath = join(rootPath, 'main.typ')
    writeFileSync(mainFilePath, source)
    try {
      const command = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(
          findRepoRootPath(),
          'target/release',
          process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
        )
      const workspace = createWorkspaceState({
        rootPath,
        mainFilePath,
        rootAccess: 'filesystem',
        files: { [mainFilePath]: source }
      })
      const provider = createTinymistSidecarProvider({
        command,
        cwd: findRepoRootPath(),
        workspace
      })
      const request = {
        filePath: mainFilePath,
        candidates,
        afterLogicalSlideIndex: 0
      }
      const expected = expect.arrayContaining([
        expect.objectContaining({
          label: 'canvas-slide',
          source: '#canvas-slide[Slide content]'
        })
      ])
      await expect(provider.discoverSlideConstructors(request)).resolves.toEqual(expected)

      const client = createTinymistSidecarClient({
        command,
        args: ['--serve'],
        cwd: findRepoRootPath()
      })
      try {
        await expect(client.discoverSlideConstructors({
          workspace,
          ...request
        })).resolves.toEqual(expected)
      } finally {
        client.dispose()
      }
    } finally {
      rmSync(rootPath, { recursive: true, force: true })
    }
  }, 60_000)
})

async function requestFixtureCandidates(fixtureName: string) {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-slide-completion-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const probeFilePath = join(rootPath, '.tylina-slide-completion.typ')
    const mainSource = readFileSync(
      new URL(`../../../fixtures/performance/${fixtureName}`, import.meta.url),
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
      return createSlideConstructorCandidates(response)
    } finally {
      stopRequests()
      transport.dispose()
      rmSync(rootPath, { recursive: true, force: true })
    }
}
