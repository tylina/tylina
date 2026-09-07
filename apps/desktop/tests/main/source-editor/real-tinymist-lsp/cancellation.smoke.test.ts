import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createTinymistLspTransport } from '@tylina/node-runtime/lsp-transport'
import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'

const smoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1' ? test : test.skip
smoke('cancelling a real native LSP operation stops its process and resynchronizes current memory source', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-lsp-cancel-'))
  const file = join(directory, 'main.typ'), uri = pathToFileURL(file).href
  await writeFile(file, '= Disk source')
  const children: { child: ChildProcessWithoutNullStreams; exit: Promise<unknown[]> }[] = []
  const service = createSourceEditorLanguageService(createDefaultTinymistLspProcessOptions(), ({ process }) =>
    createTinymistLspTransport({ process, spawnProcess(command, args, options) {
      const child = spawn(command, args, options)
      children.push({ child, exit: once(child, 'exit') })
      return child
    } }))
  const resets: unknown[] = []
  service.onReset!((event) => resets.push(event))
  const initialize = async (text: string) => {
    await service.request('initialize', { processId: null, rootUri: pathToFileURL(directory).href,
      capabilities: { workspace: { configuration: true }, textDocument: {
        definition: { linkSupport: true }, documentSymbol: { hierarchicalDocumentSymbolSupport: true }
      } }, initializationOptions: createTinymistClientConfiguration() })
    await service.notify('initialized', {})
    await service.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'typst', version: 1, text } })
    await service.request('workspace/executeCommand', { command: 'tinymist.pinMain', arguments: [file] })
  }
  const watchdog = setTimeout(() => service.dispose?.(), 15_000)
  try {
    await initialize('#lorem(100000)')
    const controller = new AbortController()
    const pending = service.request('workspace/executeCommand', { command: 'tinymist.exportPdf',
      arguments: [file, {}, { write: false, open: false }] }, controller.signal)
    const timer = setTimeout(() => controller.abort(), 100)
    try { await expect(pending).rejects.toMatchObject({ name: 'AbortError' }) }
    finally { clearTimeout(timer) }
    expect(resets).toEqual([{}])
    await children[0].exit
    expect(children[0].child.signalCode).toBe('SIGKILL')
    await initialize('= Recovered memory\n#let fresh = 42\n#fresh')
    const definition = await service.request('textDocument/definition', { textDocument: { uri }, position: { line: 2, character: 3 } })
    expect(definition).toEqual(expect.arrayContaining([expect.objectContaining({ targetUri: uri,
      targetSelectionRange: expect.objectContaining({ start: expect.objectContaining({ line: 1 }) }) })]))
    const symbols = await service.request('textDocument/documentSymbol', { textDocument: { uri } })
    expect(symbols).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Recovered memory' })]))
    const pdf = await service.request('workspace/executeCommand', { command: 'tinymist.exportPdf', arguments: [file, {}, { write: false, open: false }] }) as { data: string }
    expect(Buffer.from(pdf.data, 'base64').subarray(0, 5).toString()).toBe('%PDF-')
    expect(children).toHaveLength(2)
    expect(await readFile(file, 'utf8')).toBe('= Disk source')
  } finally {
    clearTimeout(watchdog); service.dispose?.()
    await Promise.all(children.map(({ exit }) => exit))
    await rm(directory, { recursive: true, force: true })
  }
}, 20_000)
