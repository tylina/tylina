import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { EventEmitter } from 'node:events'

export interface LspProcessOptions {
  command: string
  args: string[]
  cwd?: string
}

export interface LspJsonRpcMessage {
  jsonrpc: '2.0'
  id?: number | string | null
  method?: string
  params?: unknown
  result?: unknown
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

export interface LspMessageParser {
  push(chunk: Buffer | string): void
}

export interface SpawnedLspProcess extends EventEmitter {
  stdin: Writable
  stdout: Readable
  stderr: Readable
  kill(signal?: NodeJS.Signals | number): boolean
}

export type SpawnLspProcess = (
  command: string,
  args: string[],
  options: {
    cwd?: string
    stdio: ['pipe', 'pipe', 'pipe']
  }
) => SpawnedLspProcess

export interface TinymistLspTransport {
  notify(method: string, params: unknown): Promise<void>
  request(method: string, params: unknown): Promise<unknown>
  onNotification(handler: (notification: LspJsonRpcMessage) => void): () => void
  onRequest(handler: (request: LspJsonRpcMessage) => unknown | Promise<unknown>): () => void
  dispose(): void
}

const headerSeparator = Buffer.from('\r\n\r\n', 'ascii')

export function encodeLspJsonRpcMessage(message: LspJsonRpcMessage): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  const header = Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`, 'ascii')
  return Buffer.concat([header, body])
}

export function createLspMessageParser(
  onMessage: (message: LspJsonRpcMessage) => void
): LspMessageParser {
  let buffer = Buffer.alloc(0)

  return {
    push(chunk) {
      buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])

      while (true) {
        const headerEnd = buffer.indexOf(headerSeparator)
        if (headerEnd === -1) {
          return
        }

        const header = buffer.subarray(0, headerEnd).toString('ascii')
        const contentLength = parseContentLength(header)
        const bodyStart = headerEnd + headerSeparator.byteLength
        const bodyEnd = bodyStart + contentLength

        if (buffer.byteLength < bodyEnd) {
          return
        }

        const body = buffer.subarray(bodyStart, bodyEnd).toString('utf8')
        buffer = buffer.subarray(bodyEnd)
        onMessage(JSON.parse(body) as LspJsonRpcMessage)
      }
    }
  }
}

export function createTinymistLspTransport({
  process,
  spawnProcess = spawn as SpawnLspProcess
}: {
  process: LspProcessOptions
  spawnProcess?: SpawnLspProcess
}): TinymistLspTransport {
  let nextRequestId = 1
  let closed = false
  let stderr = ''
  const pending = new Map<
    string,
    {
      resolve: (response: unknown) => void
      reject: (error: Error) => void
    }
  >()
  const notificationHandlers = new Set<(notification: LspJsonRpcMessage) => void>()
  const requestHandlers = new Set<
    (request: LspJsonRpcMessage) => unknown | Promise<unknown>
  >()
  const child = spawnProcess(process.command, process.args, {
    cwd: process.cwd,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const parser = createLspMessageParser(handleMessage)

  child.stdout.on('data', (chunk) => {
    try {
      parser.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    } catch (error) {
      rejectAll(new Error(`Tinymist LSP returned invalid JSON-RPC: ${String(error)}`))
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
  })
  child.on('error', (error: Error) => {
    closed = true
    rejectAll(error)
  })
  child.on('close', (code: number | null, signal: string | null) => {
    closed = true
    rejectAll(
      new Error(
        `Tinymist LSP process exited with ${formatExitStatus(code, signal)}\n${stderr.trim()}`
      )
    )
  })

  function handleMessage(message: LspJsonRpcMessage): void {
    if (message.id !== undefined && !message.method) {
      const request = pending.get(String(message.id))
      if (!request) {
        return
      }
      pending.delete(String(message.id))

      if (message.error) {
        request.reject(new Error(message.error.message))
        return
      }

      request.resolve(message.result)
      return
    }

    if (message.id !== undefined && message.method) {
      void respondToServerRequest(message)
      return
    }

    if (message.method) {
      for (const handler of notificationHandlers) {
        handler(message)
      }
    }
  }

  async function respondToServerRequest(message: LspJsonRpcMessage): Promise<void> {
    const handler = requestHandlers.values().next().value
    if (!handler) {
      await writeMessage({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32601,
          message: `Unhandled Tinymist LSP server request: ${message.method}`
        }
      })
      return
    }

    try {
      const result = await handler(message)
      await writeMessage({
        jsonrpc: '2.0',
        id: message.id,
        result
      })
    } catch (error) {
      await writeMessage({
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : String(error)
        }
      })
    }
  }

  function rejectAll(error: Error): void {
    for (const request of pending.values()) {
      request.reject(error)
    }
    pending.clear()
  }

  function writeMessage(message: LspJsonRpcMessage): Promise<void> {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist LSP process is not running'))
    }

    return new Promise((resolve, reject) => {
      child.stdin.write(encodeLspJsonRpcMessage(message), (error) => {
        if (error) {
          reject(error)
          return
        }
        resolve()
      })
    })
  }

  return {
    async notify(method, params) {
      await writeMessage({
        jsonrpc: '2.0',
        method,
        params
      })
    },

    async request(method, params) {
      const id = nextRequestId++
      const response = new Promise<unknown>((resolve, reject) => {
        pending.set(String(id), { resolve, reject })
      })

      try {
        await writeMessage({
          jsonrpc: '2.0',
          id,
          method,
          params
        })
      } catch (error) {
        pending.delete(String(id))
        throw error
      }

      return response
    },

    onNotification(handler) {
      notificationHandlers.add(handler)
      return () => {
        notificationHandlers.delete(handler)
      }
    },

    onRequest(handler) {
      requestHandlers.add(handler)
      return () => {
        requestHandlers.delete(handler)
      }
    },

    dispose() {
      closed = true
      rejectAll(new Error('Tinymist LSP transport disposed'))
      child.kill()
    }
  }
}

export function createDefaultTinymistLspProcessOptions(
  startPath = process.cwd(),
  runtime: {
    resourcesPath?: string
    platform?: NodeJS.Platform
  } = {}
): LspProcessOptions {
  const rootPath = findRepoRoot(startPath)
  const configuredCommand = process.env.TYLINA_TINYMIST_LSP_COMMAND?.trim()

  if (configuredCommand) {
    return {
      command: configuredCommand,
      args: ['lsp'],
      cwd: rootPath
    }
  }

  const executable = (runtime.platform ?? process.platform) === 'win32'
    ? 'tinymist.exe'
    : 'tinymist'
  const resourcesPath = runtime.resourcesPath ?? readElectronResourcesPath()
  const binaryCandidates = [
    resourcesPath ? join(resourcesPath, 'runtime', executable) : null,
    join(rootPath, 'apps/desktop/resources/runtime', executable)
  ]

  for (const binaryPath of binaryCandidates) {
    if (binaryPath && existsSync(binaryPath)) {
      return {
        command: binaryPath,
        args: ['lsp'],
        cwd: rootPath
      }
    }
  }

  return {
    command: executable,
    args: ['lsp'],
    cwd: rootPath
  }
}

function parseContentLength(header: string): number {
  const match = /^Content-Length:\s*(\d+)$/imu.exec(header)
  if (!match) {
    throw new Error(`Missing LSP Content-Length header: ${header}`)
  }

  return Number.parseInt(match[1], 10)
}

function findRepoRoot(startPath: string): string {
  let currentPath = startPath

  while (true) {
    if (existsSync(join(currentPath, 'Cargo.toml'))) {
      return currentPath
    }

    const parentPath = dirname(currentPath)
    if (parentPath === currentPath) {
      return startPath
    }

    currentPath = parentPath
  }
}

function readElectronResourcesPath(): string | undefined {
  return (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) {
    return `code ${code}`
  }
  if (signal) {
    return `signal ${signal}`
  }
  return 'unknown status'
}
