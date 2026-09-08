import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createRequestCancellationScope } from '@tylina/editor-host/request-cancellation'
import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import { createSourceEditorLanguageServiceSession } from '../../../../../../packages/editor/src/source-editor/language-service/session'
import { loadPresenterNotes } from '../../../../../../packages/editor/src/presenter/notes'

const smoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1' ? test : test.skip

smoke.each([
  { name: 'no metadata', source: '= A presentation without notes', notes: [] },
  { name: 'empty metadata', source: '#metadata((pages: ())) <pdfpc-file>\n= A page', notes: [] },
  { name: 'Unicode notes', source: '#metadata((pages: ((idx: 0, note: "中文 notes 😀"),))) <pdfpc-file>\n= A page', notes: [[0, '中文 notes 😀']] },
  { name: 'Touying speaker notes', source: '#import "@preview/touying:0.7.4": *\n#import themes.university: *\n#show: university-theme.with()\n== A slide\nContent.\n#speaker-note[Real Touying note]', notes: [[0, 'Real Touying note']] },
  { name: 'ambiguous records', source: '#metadata((pages: ())) <pdfpc-file>\n#metadata((pages: ())) <pdfpc-file>\n= A page', error: 'more than one' },
  { name: 'label without metadata', source: '= A page <pdfpc-file>', error: 'not valid PDFPC' },
  { name: 'invalid page', source: '#metadata((pages: ((idx: -1, note: "Wrong page"),))) <pdfpc-file>\n= A page', error: 'invalid physical page' },
  { name: 'compile failure', source: '#does-not-exist()', error: 'unknown variable: does-not-exist' }
])('classifies real Tinymist presenter notes: $name', async ({ source, notes, error }) => {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-notes-')), file = join(directory, 'main.typ')
  await writeFile(file, source)
  const language = createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions())
  const requests = createRequestCancellationScope()
  const session = createSourceEditorLanguageServiceSession({ api: {
    request: ({ requestId, method, params }) => requests.run(requestId, (signal) => language.request(method, params, signal)),
    cancelRequest: requests.cancel,
    notify: ({ method, params }) => language.notify(method, params),
    onNotification: language.onNotification, onReset: language.onReset
  } })
  const signal = AbortSignal.timeout(15_000)
  try {
    const workspace = createWorkspaceState({ rootPath: directory, mainFilePath: file, files: { [file]: source } })
    const result = loadPresenterNotes({ exportApi: undefined, languageServiceSession: session, workspace, signal })
    if (error) await expect(result).rejects.toThrow(error)
    else expect([...await result]).toEqual(notes)
  } finally {
    session.dispose(); requests.dispose(); language.dispose?.()
    await rm(directory, { recursive: true, force: true })
  }
}, 20_000)
