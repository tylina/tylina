import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, test, vi } from 'vitest'

import { createDefaultTinymistLspProcessOptions } from '../../../src/main/source-editor/process-options'
import {
  createLspMessageParser,
  createTinymistLspTransport,
  encodeLspJsonRpcMessage,
  type LspJsonRpcMessage,
  type SpawnedLspProcess
} from '@tylina/node-runtime/lsp-transport'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))

describe('source editor LSP transport', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  test('encodes and parses UTF-8 Content-Length framed JSON-RPC messages', () => {
    const received: LspJsonRpcMessage[] = []
    const message = {
      jsonrpc: '2.0',
      id: 7,
      result: {
        label: '中文 completion'
      }
    } satisfies LspJsonRpcMessage
    const framed = encodeLspJsonRpcMessage(message)
    const expectedLength = Buffer.byteLength(JSON.stringify(message), 'utf8')
    const parser = createLspMessageParser((parsed) => {
      received.push(parsed)
    })

    expect(framed.toString('utf8')).toMatch(
      new RegExp(`^Content-Length: ${expectedLength}\\r\\n\\r\\n`)
    )

    parser.push(framed.subarray(0, 9))
    parser.push(framed.subarray(9, 23))
    parser.push(framed.subarray(23))

    expect(received).toEqual([message])
  })

  test('sends requests and notifications through a Tinymist LSP stdio process', async () => {
    const child = createFakeLspProcess()
    const spawnProcess = vi.fn(() => child.process)
    const transport = createTinymistLspTransport({
      process: {
        command: 'tinymist',
        args: ['lsp']
      },
      spawnProcess
    })

    const hover = transport.request('textDocument/hover', {
      textDocument: { uri: 'untitled:///main.typ' },
      position: { line: 0, character: 2 }
    })

    expect(spawnProcess).toHaveBeenCalledWith('tinymist', ['lsp'], {
      cwd: undefined,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    expect(child.sentMessages()).toEqual([
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'textDocument/hover',
        params: {
          textDocument: { uri: 'untitled:///main.typ' },
          position: { line: 0, character: 2 }
        }
      }
    ])

    child.stdout.write(
      encodeLspJsonRpcMessage({
        jsonrpc: '2.0',
        id: 1,
        result: { contents: 'hover result' }
      })
    )

    await expect(hover).resolves.toEqual({ contents: 'hover result' })

    await transport.notify('textDocument/didOpen', {
      textDocument: {
        uri: 'untitled:///main.typ',
        languageId: 'typst',
        version: 1,
        text: '= 中文\n'
      }
    })

    expect(child.sentMessages()[1]).toEqual({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri: 'untitled:///main.typ',
          languageId: 'typst',
          version: 1,
          text: '= 中文\n'
        }
      }
    })

    transport.dispose()
    expect(child.kill).toHaveBeenCalled()
  })

  test('emits server notifications including publishDiagnostics', () => {
    const child = createFakeLspProcess()
    const transport = createTinymistLspTransport({
      process: {
        command: 'tinymist',
        args: ['lsp']
      },
      spawnProcess: () => child.process
    })
    const notifications: LspJsonRpcMessage[] = []

    const unsubscribe = transport.onNotification((notification) => {
      notifications.push(notification)
    })

    child.stdout.write(
      encodeLspJsonRpcMessage({
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: 'untitled:///main.typ',
          diagnostics: [
            {
              range: {
                start: { line: 0, character: 1 },
                end: { line: 0, character: 3 }
              },
              severity: 1,
              message: '中文 diagnostic'
            }
          ]
        }
      })
    )

    unsubscribe()

    expect(notifications).toEqual([
      {
        jsonrpc: '2.0',
        method: 'textDocument/publishDiagnostics',
        params: {
          uri: 'untitled:///main.typ',
          diagnostics: [
            {
              range: {
                start: { line: 0, character: 1 },
                end: { line: 0, character: 3 }
              },
              severity: 1,
              message: '中文 diagnostic'
            }
          ]
        }
      }
    ])
  })

  test('responds to Tinymist server requests through a registered request handler', async () => {
    const child = createFakeLspProcess()
    const transport = createTinymistLspTransport({
      process: {
        command: 'tinymist',
        args: ['lsp']
      },
      spawnProcess: () => child.process
    })
    const receivedRequests: LspJsonRpcMessage[] = []

    const unsubscribe = transport.onRequest(async (request) => {
      receivedRequests.push(request)
      return [{ triggerSuggest: true }]
    })

    child.stdout.write(
      encodeLspJsonRpcMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'workspace/configuration',
        params: {
          items: [{ section: 'tinymist' }]
        }
      })
    )

    await new Promise((resolve) => setImmediate(resolve))
    unsubscribe()

    expect(receivedRequests).toEqual([
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'workspace/configuration',
        params: {
          items: [{ section: 'tinymist' }]
        }
      }
    ])
    expect(child.sentMessages()).toEqual([
      {
        jsonrpc: '2.0',
        id: 3,
        result: [{ triggerSuggest: true }]
      }
    ])
  })

  test('rejects pending requests when the Tinymist LSP process exits', async () => {
    const child = createFakeLspProcess()
    const transport = createTinymistLspTransport({
      process: {
        command: 'tinymist',
        args: ['lsp']
      },
      spawnProcess: () => child.process
    })

    const completion = transport.request('textDocument/completion', {
      textDocument: { uri: 'untitled:///main.typ' },
      position: { line: 0, character: 1 }
    })
    child.stderr.write('tinymist crashed')
    child.process.emit('close', 1, null)

    await expect(completion).rejects.toThrow('Tinymist LSP process exited with code 1')
    await expect(completion).rejects.toThrow('tinymist crashed')
  })

  test('disposal while replying to a server request cannot produce an unhandled rejection', async () => {
    const child = createFakeLspProcess()
    const transport = createTinymistLspTransport({ process: { command: 'tinymist', args: ['lsp'] }, spawnProcess: () => child.process })
    let complete!: (value: unknown) => void
    transport.onRequest(() => new Promise((resolve) => { complete = resolve }))
    child.stdout.write(encodeLspJsonRpcMessage({ jsonrpc: '2.0', id: 9, method: 'workspace/configuration' }))
    transport.dispose()
    complete([])
    await new Promise((resolve) => setImmediate(resolve))
    expect(child.sentMessages()).toEqual([])
    await expect(transport.request('textDocument/hover', {})).rejects.toThrow('not running')
  })

  test('invalid output closes the process and refuses later requests', async () => {
    const child = createFakeLspProcess()
    const transport = createTinymistLspTransport({ process: { command: 'tinymist', args: ['lsp'] }, spawnProcess: () => child.process })
    const request = transport.request('initialize', {}).catch((error) => error)
    child.stdout.write('Content-Length: 1\r\n\r\n{')
    expect(await request).toBeInstanceOf(Error)
    expect(child.kill).toHaveBeenCalledTimes(1)
    await expect(transport.request('initialize', {})).rejects.toThrow('not running')
  })

  test('uses Tinymist from PATH when no prepared runtime binary exists', () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-tinymist-path-'))
    writeFileSync(join(rootPath, 'Cargo.toml'), '[workspace]\n')

    expect(createDefaultTinymistLspProcessOptions(rootPath)).toEqual({
      command: process.platform === 'win32' ? 'tinymist.exe' : 'tinymist',
      args: ['lsp'],
      cwd: rootPath
    })
  })

  test('uses an explicitly configured Tinymist LSP command before local dev fallbacks', () => {
    vi.stubEnv('TYLINA_TINYMIST_LSP_COMMAND', '/custom/bin/tinymist')

    expect(createDefaultTinymistLspProcessOptions(repoRootPath)).toEqual({
      command: '/custom/bin/tinymist',
      args: ['lsp'],
      cwd: repoRootPath
    })
  })

  test('uses a packaged Tinymist binary before the prepared development binary', () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-tinymist-runtime-'))
    const resourcesPath = join(rootPath, 'packaged-resources')
    const executable = process.platform === 'win32' ? 'tinymist.exe' : 'tinymist'
    const binaryPath = join(resourcesPath, 'runtime', executable)
    mkdirSync(join(resourcesPath, 'runtime'), { recursive: true })
    writeFileSync(join(rootPath, 'Cargo.toml'), '[workspace]\n')
    writeFileSync(binaryPath, '')

    expect(
      createDefaultTinymistLspProcessOptions(rootPath, { resourcesPath })
    ).toEqual({
      command: binaryPath,
      args: ['lsp'],
      cwd: rootPath
    })
  })

  test('uses the prepared remote Tinymist binary during development', () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-tinymist-prepared-'))
    const executable = process.platform === 'win32' ? 'tinymist.exe' : 'tinymist'
    const binaryPath = join(rootPath, 'apps/desktop/resources/runtime', executable)
    mkdirSync(dirname(binaryPath), { recursive: true })
    writeFileSync(join(rootPath, 'Cargo.toml'), '[workspace]\n')
    writeFileSync(binaryPath, '')

    expect(createDefaultTinymistLspProcessOptions(rootPath)).toEqual({
      command: binaryPath,
      args: ['lsp'],
      cwd: rootPath
    })
  })
})

function createFakeLspProcess(): {
  process: SpawnedLspProcess
  stdout: PassThrough
  stderr: PassThrough
  sentMessages(): LspJsonRpcMessage[]
  kill: ReturnType<typeof vi.fn>
} {
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const writes: Buffer[] = []
  const kill = vi.fn()
  const stdin = new Writable({
    write(chunk, _encoding, callback) {
      writes.push(Buffer.from(chunk))
      callback()
    }
  })
  const process = Object.assign(new EventEmitter(), {
    stdin,
    stdout,
    stderr,
    kill
  }) as SpawnedLspProcess

  return {
    process,
    stdout,
    stderr,
    kill,
    sentMessages() {
      const messages: LspJsonRpcMessage[] = []
      const parser = createLspMessageParser((message) => {
        messages.push(message)
      })
      parser.push(Buffer.concat(writes))
      return messages
    }
  }
}
