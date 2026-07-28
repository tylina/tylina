import {
  PROTOCOL_VERSION,
  RequestError,
  client,
  methods,
  ndJsonStream,
  type AgentCapabilities,
  type AuthMethod,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
  type StopReason
} from '@agentclientprotocol/sdk'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'

const START_TIMEOUT_MS = 20_000
const CLOSE_TIMEOUT_MS = 2_000
const MAX_STDERR_LENGTH = 16 * 1024

export interface CodexAcpRuntimeCallbacks {
  onUpdate(update: SessionUpdate): void
  onUnexpectedExit(message: string): void
  requestPermission(
    request: RequestPermissionRequest
  ): Promise<RequestPermissionResponse>
}

export interface CodexAcpRuntime {
  readonly agentName: string
  readonly protocolVersion: number
  readonly authMethods: AuthMethod[]
  authenticate(methodId: string): Promise<void>
  startSession(cwd: string): Promise<void>
  prompt(prompt: string, context?: string | null): Promise<StopReason>
  cancel(): Promise<void>
  close(): Promise<void>
}

export interface CreateCodexAcpRuntimeOptions {
  cwd: string
  callbacks: CodexAcpRuntimeCallbacks
  adapterEntrypoint: string
  executablePath?: string
  clientVersion?: string
  env?: NodeJS.ProcessEnv
  spawnProcess?: (
    executablePath: string,
    args: string[],
    options: {
      cwd: string
      env: NodeJS.ProcessEnv
      stdio: ['pipe', 'pipe', 'pipe']
      windowsHide: boolean
    }
  ) => ChildProcessWithoutNullStreams
  startTimeoutMs?: number
}

export class AcpAuthenticationRequiredError extends Error {
  constructor() {
    super('Authentication required')
    this.name = 'AcpAuthenticationRequiredError'
  }
}

export async function createCodexAcpRuntime({
  cwd,
  callbacks,
  adapterEntrypoint,
  executablePath = process.execPath,
  clientVersion = 'development',
  env = process.env,
  spawnProcess = spawn,
  startTimeoutMs = START_TIMEOUT_MS
}: CreateCodexAcpRuntimeOptions): Promise<CodexAcpRuntime> {
  const child = spawnProcess(executablePath, [adapterEntrypoint], {
    cwd,
    env: createCodexAcpEnvironment(env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  let stderr = ''
  let isClosed = false
  let didReportUnexpectedExit = false
  let acpSessionId: string | null = null
  let agentCapabilities: AgentCapabilities = {}

  child.stderr.on('data', (data: Buffer | string) => {
    stderr = `${stderr}${String(data)}`.slice(-MAX_STDERR_LENGTH)
  })

  const app = client({ name: 'Tylina' })
    .onRequest(methods.client.session.requestPermission, ({ params }) =>
      callbacks.requestPermission(params)
    )
    .onNotification(methods.client.session.update, ({ params }) => {
      if (params.sessionId === acpSessionId) callbacks.onUpdate(params.update)
    })
  const output = Writable.toWeb(child.stdin) as WritableStream<Uint8Array>
  const input = Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>
  const connection = app.connect(ndJsonStream(output, input))

  const startupFailure = new Promise<never>((_resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (!isClosed) {
        reject(new Error(createExitMessage(code, signal, stderr)))
      }
    })
  })

  try {
    const initialized = await withTimeout(
      Promise.race([
        connection.agent.request(methods.agent.initialize, {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: {
            name: 'tylina',
            title: 'Tylina',
            version: clientVersion
          }
        }),
        startupFailure
      ]),
      startTimeoutMs,
      'ACP agent initialization timed out'
    )
    agentCapabilities = initialized.agentCapabilities ?? {}
    const runtime: CodexAcpRuntime = {
      agentName: initialized.agentInfo?.title ??
        initialized.agentInfo?.name ??
        'Codex',
      protocolVersion: initialized.protocolVersion,
      authMethods: initialized.authMethods ?? [],

      async authenticate(methodId) {
        await connection.agent.request(methods.agent.authenticate, { methodId })
      },

      async startSession(sessionCwd) {
        try {
          const session = await withTimeout(
            connection.agent.request(methods.agent.session.new, {
              cwd: sessionCwd,
              mcpServers: []
            }),
            startTimeoutMs,
            'ACP session initialization timed out'
          )
          acpSessionId = session.sessionId
        } catch (error) {
          if (isAuthenticationRequired(error)) throw new AcpAuthenticationRequiredError()
          throw error
        }
      },

      async prompt(prompt, context) {
        if (!acpSessionId) throw new Error('ACP session is not ready')
        const response = await connection.agent.request(methods.agent.session.prompt, {
          sessionId: acpSessionId,
          prompt: context
            ? [
                { type: 'text', text: prompt },
                { type: 'text', text: context }
              ]
            : [{ type: 'text', text: prompt }]
        })
        return response.stopReason
      },

      async cancel() {
        if (!acpSessionId) return
        await connection.agent.notify(methods.agent.session.cancel, {
          sessionId: acpSessionId
        })
      },

      async close() {
        if (isClosed) return
        isClosed = true
        if (acpSessionId && agentCapabilities.sessionCapabilities?.close) {
          await withTimeout(
            connection.agent.request(methods.agent.session.close, {
              sessionId: acpSessionId
            }),
            CLOSE_TIMEOUT_MS,
            'ACP session close timed out'
          ).catch(() => undefined)
        }
        connection.close()
        if (child.exitCode === null && child.signalCode === null) child.kill()
      }
    }

    child.once('exit', (code, signal) => {
      if (isClosed || didReportUnexpectedExit) return
      didReportUnexpectedExit = true
      callbacks.onUnexpectedExit(createExitMessage(code, signal, stderr))
    })
    void connection.closed.then(() => {
      if (isClosed || didReportUnexpectedExit) return
      didReportUnexpectedExit = true
      callbacks.onUnexpectedExit(
        stderr.trim() || 'The ACP agent connection closed unexpectedly'
      )
    })
    return runtime
  } catch (error) {
    isClosed = true
    connection.close()
    if (child.exitCode === null && child.signalCode === null) child.kill()
    throw error
  }
}

export function resolveCodexAcpEntrypoint({
  isPackaged,
  resourcesPath
}: {
  isPackaged: boolean
  resourcesPath: string
}): string {
  if (isPackaged) {
    return join(
      resourcesPath,
      'app.asar.unpacked',
      'node_modules',
      '@agentclientprotocol',
      'codex-acp',
      'dist',
      'index.js'
    )
  }
  return createRequire(import.meta.url).resolve('@agentclientprotocol/codex-acp')
}

function createCodexAcpEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...env,
    ELECTRON_RUN_AS_NODE: '1',
    INITIAL_AGENT_MODE: env.INITIAL_AGENT_MODE?.trim() || 'agent'
  }
}

function isAuthenticationRequired(error: unknown): boolean {
  return error instanceof RequestError &&
    error.code === -32000 &&
    error.message.toLocaleLowerCase().includes('authentication required')
}

function createExitMessage(
  code: number | null,
  signal: NodeJS.Signals | null,
  stderr: string
): string {
  const detail = stderr.trim()
  if (detail) return detail
  if (signal) return `ACP agent exited after signal ${signal}`
  return `ACP agent exited with code ${code ?? 0}`
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs)
      })
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}
