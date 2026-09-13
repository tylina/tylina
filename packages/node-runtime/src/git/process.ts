import { spawn } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

const OUTPUT_LIMIT = 64 * 1024 * 1024
const TRANSACTION_TIMEOUT_MS = 15_000

export class GitCommandError extends Error {
  constructor(readonly args: readonly string[], readonly exitCode: number | null, stderr: Buffer) {
    const detail = stderr.toString('utf8').trim()
    super(detail || `Git command failed${exitCode === null ? '' : ` with exit code ${exitCode}`}`)
    this.name = 'GitCommandError'
  }
}

export async function runGit(
  cwd: string,
  args: readonly string[],
  input?: Buffer,
  extraEnv: NodeJS.ProcessEnv = {},
  signal?: AbortSignal
): Promise<Buffer> {
  signal?.throwIfAborted()
  const env = gitEnvironment(extraEnv)
  const commandArgs = ['-c', 'core.fsmonitor=false', ...args]
  return new Promise((resolveOutput, reject) => {
    const child = spawn('git', commandArgs, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const abort = () => { child.kill('SIGKILL') }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const stdout: Buffer[] = [], stderr: Buffer[] = []
    let stdoutBytes = 0, stderrBytes = 0, spawnError: Error | undefined, overflow = false
    const collect = (parts: Buffer[], bytes: number, chunk: Buffer) => {
      const next = bytes + chunk.length
      if (next > OUTPUT_LIMIT) {
        overflow = true
        child.kill('SIGKILL')
        return bytes
      }
      parts.push(chunk)
      return next
    }
    child.stdout.on('data', (chunk: Buffer) => { stdoutBytes = collect(stdout, stdoutBytes, chunk) })
    child.stderr.on('data', (chunk: Buffer) => { stderrBytes = collect(stderr, stderrBytes, chunk) })
    child.stdin.on('error', () => {})
    child.on('error', (error) => { spawnError = error })
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) { reject(signal.reason); return }
      if (spawnError) { reject(normalizeSpawnError(spawnError)); return }
      if (overflow) { reject(new Error('Git command output exceeded the safety limit')); return }
      const errorOutput = Buffer.concat(stderr)
      if (code !== 0) { reject(new GitCommandError(args, code, errorOutput)); return }
      resolveOutput(Buffer.concat(stdout))
    })
    if (input) child.stdin.end(input)
    else child.stdin.end()
  })
}

/**
 * Holds Git's own reference locks after `prepare`, validates HEAD while they are
 * held, then commits or aborts the transaction. This closes the HEAD-switch race.
 */
export async function runPreparedGitTransaction(
  cwd: string,
  args: readonly string[],
  beforePrepare: string,
  validatePrepared: () => Promise<void>
): Promise<void> {
  const child = spawn('git', ['-c', 'core.fsmonitor=false', ...args], {
    cwd,
    env: gitEnvironment(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe']
  })

  await new Promise<void>((resolveTransaction, rejectTransaction) => {
    const stdout: Buffer[] = [], stderr: Buffer[] = []
    let stdoutBytes = 0, stderrBytes = 0
    let outputTail = '', spawnError: Error | undefined, overflow = false
    let prepareSeen = false, decisionSent = false, failure: Error | undefined
    let settled = false, transactionTimer: NodeJS.Timeout | undefined
    let interruptTimer: NodeJS.Timeout | undefined, hardKillTimer: NodeJS.Timeout | undefined

    const finish = (error?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(transactionTimer)
      clearTimeout(interruptTimer)
      clearTimeout(hardKillTimer)
      if (error) rejectTransaction(error)
      else resolveTransaction()
    }
    const sendDecision = (decision: 'commit' | 'abort') => {
      if (decisionSent || child.stdin.destroyed || child.stdin.writableEnded) return
      decisionSent = true
      clearTimeout(transactionTimer)
      child.stdin.end(`${decision}\n`)
    }
    const interruptIfStuck = () => {
      if (settled) return
      child.kill('SIGTERM')
      hardKillTimer = setTimeout(() => {
        if (settled) return
        failure = new Error(`${failure?.message ?? 'Git aborted the reference transaction.'} Git did not stop cleanly; a reference or index lock may need manual cleanup.`)
        child.kill('SIGKILL')
      }, 5_000)
    }
    const requestAbort = (error: unknown) => {
      if (!failure) failure = asError(error)
      clearTimeout(transactionTimer)
      if (prepareSeen) sendDecision('abort')
      else if (!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.end()
      interruptTimer ??= setTimeout(interruptIfStuck, 2_000)
    }

    transactionTimer = setTimeout(() => {
      requestAbort(new Error('Git reference transaction timed out; refresh and try again.'))
    }, TRANSACTION_TIMEOUT_MS)

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > OUTPUT_LIMIT) {
        overflow = true
        requestAbort(new Error('Git transaction output exceeded the safety limit'))
        return
      }
      if (failure !== undefined) return
      stdout.push(chunk)
      outputTail += chunk.toString('utf8')
      const lines = outputTail.split(/\r?\n/)
      outputTail = lines.pop() ?? ''
      if (!prepareSeen && lines.some((line) => line === 'prepare: ok')) {
        prepareSeen = true
        void validatePrepared().then(
          () => failure === undefined ? sendDecision('commit') : sendDecision('abort'),
          (error: unknown) => requestAbort(error)
        )
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length
      if (stderrBytes > OUTPUT_LIMIT) {
        overflow = true
        requestAbort(new Error('Git transaction output exceeded the safety limit'))
        return
      }
      if (failure === undefined) stderr.push(chunk)
    })
    child.stdin.on('error', () => {})
    child.on('error', (error) => { spawnError = error })
    child.on('close', (code) => {
      if (settled) return
      clearTimeout(transactionTimer)
      clearTimeout(interruptTimer)
      clearTimeout(hardKillTimer)
      if (failure !== undefined) { finish(failure); return }
      if (spawnError) {
        finish(normalizeSpawnError(spawnError))
        return
      }
      if (overflow) { finish(new Error('Git transaction output exceeded the safety limit')); return }
      if (!prepareSeen) { finish(new GitCommandError(args, code, Buffer.concat(stderr))); return }
      if (code !== 0) { finish(new GitCommandError(args, code, Buffer.concat(stderr))); return }
      finish()
    })
    child.stdin.write(`${beforePrepare}prepare\n`)
  })
}

function normalizeSpawnError(error: Error): Error {
  return 'code' in error && error.code === 'ENOENT'
    ? new Error('Git is not installed or is not available on PATH. Install Git and try again.')
    : error
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error ?? 'Git reference validation failed'))
}

function gitEnvironment(extraEnv: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
    LANG: 'C'
  }
  for (const key of [
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE',
    'GIT_CEILING_DIRECTORIES'
  ]) delete env[key]
  Object.assign(env, extraEnv)
  return env
}

export interface GitLocation {
  workspaceRoot: string
  rootPath: string
}

export async function canonicalDirectory(input: string): Promise<string> {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Choose a workspace folder for Git')
  const path = await realpath(resolve(input))
  if (!(await stat(path)).isDirectory()) throw new Error('The Git workspace is not a directory')
  return path
}

export async function locateRepository(input: string): Promise<GitLocation | null> {
  const workspaceRoot = await canonicalDirectory(input)
  let output: Buffer
  try {
    output = await runGit(workspaceRoot, ['rev-parse', '--show-toplevel'])
  } catch (error) {
    if (error instanceof GitCommandError && /not a git repository|must be run in a work tree/i.test(error.message)) return null
    throw error
  }
  const reported = output.toString('utf8').replace(/[\r\n]+$/, '')
  if (!reported || reported.includes('\n') || reported.includes('\r')) throw new Error('Git returned an invalid repository root')
  return { workspaceRoot, rootPath: await realpath(reported) }
}

export async function requireRepository(input: string): Promise<GitLocation> {
  const location = await locateRepository(input)
  if (!location) throw new Error('Initialize Git for this workspace first')
  return location
}

export function decodeGitPath(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Git contains a filename that cannot be represented as UTF-8')
  }
}
