import { EngineOperationCancelled, type ObserveEngineOperation } from '../protocol/engine-operation'
import {
  spawn,
  type ChildProcessWithoutNullStreams
} from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { createInterface, type Interface } from 'node:readline'

import type {
  SidecarRequest,
  SidecarServeRequest,
  SidecarServeResponse
} from '../protocol/sidecar-request'

const DEFAULT_RESTART_ATTEMPTS = 3
const STDERR_LIMIT = 64 * 1024

export interface RestartingSidecarTransport {
  request(request: SidecarRequest, signal?: AbortSignal): Promise<unknown>
  dispose(): void
}

export interface SidecarTransportPerformanceSample {
  sequence: number
  queryKind: SidecarRequest['query']['kind']
  sourceRevision: number
  documentTargetIntent?: string | null
  documentTargetDirection?: string | null
  sourceOffset?: number
  documentTargetOffset?: number
  documentTargetResultKind?: string | null
  documentTargetResultOffset?: number | null
  full?: boolean
  hasDocumentTargetProbe?: boolean
  startedAtMs: number
  completedAtMs: number
  durationMs: number
  succeeded: boolean
}

export type SidecarTransportPerformanceObserver = (
  sample: SidecarTransportPerformanceSample
) => void

interface SidecarProcess {
  child: ChildProcessWithoutNullStreams
  stdout: Interface
  pending: Map<number, PendingRequest>
  stderr: string
  stopped: boolean
}

interface PendingRequest {
  finish(): void
  resolve(response: unknown): void
  reject(error: Error): void
}

class RecoverableSidecarError extends Error {}

export function createRestartingSidecarTransport({
  command,
  args = [],
  cwd,
  restartAttempts = DEFAULT_RESTART_ATTEMPTS,
  performanceObserver,
  observeOperation
}: {
  command: string
  args?: string[]
  cwd?: string
  restartAttempts?: number
  performanceObserver?: SidecarTransportPerformanceObserver
  observeOperation?: ObserveEngineOperation
}): RestartingSidecarTransport {
  let nextRequestId = 1
  let nextPerformanceSequence = 1
  let currentProcess: SidecarProcess | null = null
  let disposed = false
  const maxRestartAttempts = Number.isFinite(restartAttempts)
    ? Math.max(0, Math.floor(restartAttempts))
    : DEFAULT_RESTART_ATTEMPTS

  function spawnProcess(): SidecarProcess {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const process: SidecarProcess = {
      child,
      stdout: createInterface({ input: child.stdout }),
      pending: new Map(),
      stderr: '',
      stopped: false
    }
    currentProcess = process

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      process.stderr = `${process.stderr}${chunk}`.slice(-STDERR_LIMIT)
    })
    child.on('error', (error) => {
      failProcess(
        process,
        new RecoverableSidecarError(
          `Tinymist sidecar failed to start: ${error.message}`
        ),
        true
      )
    })
    child.on('close', (code: number | null, signal: string | null) => {
      const stderr = process.stderr.trim()
      failProcess(process, new RecoverableSidecarError(
        `Tinymist sidecar exited with ${formatExitStatus(code, signal)}` +
          (stderr ? `\n${stderr}` : '')
      ))
    })
    child.stdin.on('error', (error) => {
      failProcess(
        process,
        new RecoverableSidecarError(
          `Tinymist sidecar input failed: ${error.message}`
        ),
        true
      )
    })
    process.stdout.on('line', (line) => handleResponseLine(process, line))

    return process
  }

  function handleResponseLine(process: SidecarProcess, line: string): void {
    let response: SidecarServeResponse
    try {
      const parsed: unknown = JSON.parse(line)
      if (!isSidecarServeResponse(parsed)) {
        throw new Error('response shape is invalid')
      }
      response = parsed
    } catch (error) {
      failProcess(
        process,
        new RecoverableSidecarError(
          `Tinymist sidecar returned invalid JSON: ${String(error)}`
        ),
        true
      )
      return
    }

    const pendingRequest = process.pending.get(response.id)
    if (!pendingRequest) return
    process.pending.delete(response.id)
    pendingRequest.finish()

    if (response.error !== undefined) {
      pendingRequest.reject(new Error(response.error))
      return
    }
    pendingRequest.resolve(response.result)
  }

  function failProcess(
    process: SidecarProcess,
    error: Error,
    kill = false
  ): void {
    if (process.stopped) return
    process.stopped = true
    if (currentProcess === process) currentProcess = null
    process.stdout.close()
    for (const pendingRequest of process.pending.values()) {
      pendingRequest.finish()
      pendingRequest.reject(error)
    }
    process.pending.clear()
    if (kill && !process.child.killed) process.child.kill()
  }

  function requestOnce(request: SidecarRequest, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    if (disposed) return Promise.reject(new Error('Tinymist sidecar disposed'))
    const process = currentProcess?.stopped
      ? spawnProcess()
      : currentProcess ?? spawnProcess()
    const id = nextRequestId++
    const serveRequest: SidecarServeRequest = { id, ...request }

    return new Promise((resolve, reject) => {
      const cancel = () => {
        if (process.pending.has(id)) {
          failProcess(process, new EngineOperationCancelled())
          process.child.kill('SIGKILL')
        }
      }
      const cleanup = () => signal?.removeEventListener('abort', cancel)
      process.pending.set(id, { resolve, reject, finish: cleanup })
      signal?.addEventListener('abort', cancel, { once: true })
      const finish = observeOperation?.({ kind: request.query.kind, cancel })
      const pending = process.pending.get(id)
      if (pending) pending.finish = () => { cleanup(); finish?.() }
      else { finish?.(); return }
      process.child.stdin.write(`${JSON.stringify(serveRequest)}\n`, (error) => {
        if (!error) return
        failProcess(
          process,
          new RecoverableSidecarError(
            `Tinymist sidecar input failed: ${error.message}`
          ),
          true
        )
      })
    })
  }

  async function requestWithRestart(request: SidecarRequest, signal?: AbortSignal): Promise<unknown> {
    const attempts = maxRestartAttempts + 1
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await requestOnce(request, signal)
      } catch (error) {
        if (
          disposed ||
          !(error instanceof RecoverableSidecarError) ||
          attempt === attempts
        ) {
          if (error instanceof RecoverableSidecarError && attempt === attempts) {
            throw new Error(
              `Tinymist sidecar failed after ${attempt} attempts: ${error.message}`,
              { cause: error }
            )
          }
          throw error
        }
      }
    }
    throw new Error('Tinymist sidecar request failed')
  }

  async function requestWithPerformance(request: SidecarRequest, signal?: AbortSignal): Promise<unknown> {
    const sequence = nextPerformanceSequence++
    const startedAt = performance.now()
    let succeeded = false
    let response: unknown
    try {
      response = await requestWithRestart(request, signal)
      succeeded = true
      return response
    } finally {
      const completedAt = performance.now()
      try {
        performanceObserver?.({
          sequence,
          queryKind: request.query.kind,
          sourceRevision: request.workspace.sourceRevision,
          ...(request.query.kind === 'sourceOffsetToRenderedPositions'
            ? { sourceOffset: request.query.offset } : {}),
          ...(request.query.kind === 'documentTargetForSourceOffset' ||
              request.query.kind === 'documentTargetForVisualNavigation'
            ? {
                documentTargetIntent: request.query.context?.intent ?? null,
                documentTargetDirection: request.query.context?.direction ?? null,
                documentTargetOffset: request.query.offset,
                ...documentTargetPerformanceResult(response)
              }
            : {}),
          ...(request.query.kind === 'compileToIncrementalSvgFrame'
            ? {
                full: request.query.full,
                hasDocumentTargetProbe: Boolean(request.query.documentTargetProbe)
              }
            : {}),
          startedAtMs: startedAt,
          completedAtMs: completedAt,
          durationMs: completedAt - startedAt,
          succeeded
        })
      } catch {
        // Profiling must never change provider behavior.
      }
    }
  }

  return {
    request: performanceObserver
      ? requestWithPerformance
      : requestWithRestart,
    dispose() {
      if (disposed) return
      disposed = true
      const process = currentProcess
      if (!process) return
      failProcess(process, new Error('Tinymist sidecar disposed'))
      process.child.stdin.end()
      process.child.kill()
    }
  }
}

function documentTargetPerformanceResult(response: unknown): {
  documentTargetResultKind: string | null
  documentTargetResultOffset: number | null
} {
  const record = isRecord(response) ? response : null
  if (!record) {
    return {
      documentTargetResultKind: null,
      documentTargetResultOffset: null
    }
  }
  const target = isRecord(record.target) ? record.target : record
  const range = isRecord(target.range)
    ? target.range
    : null
  const start = range && isRecord(range.start)
    ? range.start
    : null
  return {
    documentTargetResultKind:
      typeof target.kind === 'string' ? target.kind : null,
    documentTargetResultOffset:
      start && typeof start.offset === 'number'
        ? start.offset
        : null
  }
}

function isSidecarServeResponse(value: unknown): value is SidecarServeResponse {
  if (!isRecord(value) || typeof value.id !== 'number') return false
  if ('error' in value) return typeof value.error === 'string'
  return 'result' in value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) return `code ${code}`
  return `signal ${signal ?? 'unknown'}`
}
