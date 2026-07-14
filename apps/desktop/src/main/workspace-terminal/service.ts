import type { IpcMain, WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import * as nodePty from 'node-pty'
import type { IPty } from 'node-pty'

import {
  WORKSPACE_TERMINAL_CHANNELS,
  chunkTerminalData,
  normalizeTerminalDimensions,
  normalizeTerminalInput,
  normalizeTerminalSessionId,
  type CreateWorkspaceTerminalRequest,
  type WorkspaceTerminalResizeRequest,
  type WorkspaceTerminalSessionDescriptor,
  type WorkspaceTerminalWriteRequest
} from '../../shared/workspace-terminal'

const MAX_PENDING_OUTPUT_LENGTH = 1024 * 1024
const MAX_IPC_OUTPUT_CHUNK_LENGTH = 256 * 1024

interface TerminalOwner {
  id: number
  isDestroyed(): boolean
  send(channel: string, ...args: unknown[]): void
  once(event: 'destroyed', listener: () => void): unknown
}

interface OwnedTerminal {
  descriptor: WorkspaceTerminalSessionDescriptor
  owner: TerminalOwner
  process: IPty
  isAttached: boolean
  isClosed: boolean
  output: string
  flushScheduled: boolean
}

type SpawnTerminal = typeof nodePty.spawn

export interface WorkspaceTerminalService {
  create(
    owner: TerminalOwner,
    request: CreateWorkspaceTerminalRequest
  ): WorkspaceTerminalSessionDescriptor
  attach(owner: TerminalOwner, sessionId: string): void
  write(owner: TerminalOwner, request: WorkspaceTerminalWriteRequest): void
  resize(owner: TerminalOwner, request: WorkspaceTerminalResizeRequest): void
  close(owner: TerminalOwner, sessionId: string): void
  closeAll(owner: TerminalOwner): void
  dispose(): void
}

export function createWorkspaceTerminalService({
  spawnTerminal = nodePty.spawn,
  platform = process.platform,
  env = process.env,
  homePath = homedir(),
  scheduleFlush = queueMicrotask
}: {
  spawnTerminal?: SpawnTerminal
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  homePath?: string
  scheduleFlush?: (callback: () => void) => void
} = {}): WorkspaceTerminalService {
  const sessions = new Map<string, OwnedTerminal>()
  const ownerSessionIds = new Map<number, Set<string>>()
  const observedOwnerIds = new Set<number>()
  const ownerSequence = new Map<number, number>()

  const service: WorkspaceTerminalService = {
    create(owner, request) {
      const dimensions = requireTerminalDimensions(request?.cols, request?.rows)
      const cwd = resolveTerminalCwd(request?.workspaceRootPath, homePath)
      const shell = resolveTerminalShell(platform, env)
      const sequence = (ownerSequence.get(owner.id) ?? 0) + 1
      ownerSequence.set(owner.id, sequence)
      const shellName = basename(shell.file).replace(/\.exe$/i, '') || 'terminal'
      const descriptor: WorkspaceTerminalSessionDescriptor = {
        id: randomUUID(),
        title: `${shellName} ${sequence}`,
        cwd,
        shell: shell.file
      }
      const process = spawnTerminal(shell.file, shell.args, {
        name: 'xterm-256color',
        cols: dimensions.cols,
        rows: dimensions.rows,
        cwd,
        env: createTerminalEnvironment(env)
      })
      const session: OwnedTerminal = {
        descriptor,
        owner,
        process,
        isAttached: false,
        isClosed: false,
        output: '',
        flushScheduled: false
      }
      sessions.set(descriptor.id, session)
      const sessionIds = ownerSessionIds.get(owner.id) ?? new Set<string>()
      sessionIds.add(descriptor.id)
      ownerSessionIds.set(owner.id, sessionIds)
      observeOwner(owner)

      process.onData((data) => appendOutput(session, data))
      process.onExit(({ exitCode, signal }) => {
        if (session.isClosed) return
        flushOutput(session)
        removeSession(session)
        if (!owner.isDestroyed()) {
          owner.send(WORKSPACE_TERMINAL_CHANNELS.exit, {
            sessionId: descriptor.id,
            exitCode,
            signal
          })
        }
      })
      return descriptor
    },

    attach(owner, sessionId) {
      const session = requireOwnedSession(owner, sessionId)
      session.isAttached = true
      scheduleOutputFlush(session)
    },

    write(owner, request) {
      const sessionId = normalizeTerminalSessionId(request?.sessionId)
      const data = normalizeTerminalInput(request?.data)
      if (!sessionId || data === null) return
      const session = getOwnedSession(owner, sessionId)
      if (session && !session.isClosed) session.process.write(data)
    },

    resize(owner, request) {
      const sessionId = normalizeTerminalSessionId(request?.sessionId)
      const dimensions = normalizeTerminalDimensions(request?.cols, request?.rows)
      if (!sessionId || !dimensions) return
      const session = getOwnedSession(owner, sessionId)
      if (session && !session.isClosed) {
        session.process.resize(dimensions.cols, dimensions.rows)
      }
    },

    close(owner, sessionId) {
      const normalizedId = normalizeTerminalSessionId(sessionId)
      if (!normalizedId) return
      const session = getOwnedSession(owner, normalizedId)
      if (session) closeSession(session)
    },

    closeAll(owner) {
      closeOwnerSessions(owner.id)
    },

    dispose() {
      for (const session of [...sessions.values()]) closeSession(session)
      ownerSessionIds.clear()
      observedOwnerIds.clear()
      ownerSequence.clear()
    }
  }

  return service

  function observeOwner(owner: TerminalOwner): void {
    if (observedOwnerIds.has(owner.id)) return
    observedOwnerIds.add(owner.id)
    owner.once('destroyed', () => {
      closeOwnerSessions(owner.id)
      observedOwnerIds.delete(owner.id)
      ownerSequence.delete(owner.id)
    })
  }

  function closeOwnerSessions(ownerId: number): void {
    const sessionIds = ownerSessionIds.get(ownerId)
    if (!sessionIds) return
    for (const sessionId of [...sessionIds]) {
      const session = sessions.get(sessionId)
      if (session) closeSession(session)
    }
    ownerSessionIds.delete(ownerId)
  }

  function appendOutput(session: OwnedTerminal, data: string): void {
    if (session.isClosed || data.length === 0) return
    session.output += data
    if (!session.isAttached && session.output.length > MAX_PENDING_OUTPUT_LENGTH) {
      session.output = `\r\n[Earlier terminal output omitted]\r\n${session.output.slice(
        -MAX_PENDING_OUTPUT_LENGTH
      )}`
    }
    if (session.isAttached) scheduleOutputFlush(session)
  }

  function scheduleOutputFlush(session: OwnedTerminal): void {
    if (session.flushScheduled || session.isClosed || session.output.length === 0) return
    session.flushScheduled = true
    scheduleFlush(() => {
      session.flushScheduled = false
      flushOutput(session)
    })
  }

  function flushOutput(session: OwnedTerminal): void {
    if (
      session.isClosed ||
      !session.isAttached ||
      session.output.length === 0 ||
      session.owner.isDestroyed()
    ) return
    const output = session.output
    session.output = ''
    for (const data of chunkTerminalData(output, MAX_IPC_OUTPUT_CHUNK_LENGTH)) {
      session.owner.send(WORKSPACE_TERMINAL_CHANNELS.data, {
        sessionId: session.descriptor.id,
        data
      })
    }
  }

  function closeSession(session: OwnedTerminal): void {
    if (session.isClosed) return
    session.isClosed = true
    removeSession(session)
    try {
      session.process.kill()
    } catch {
      // The PTY may already have exited between the renderer request and this call.
    }
  }

  function removeSession(session: OwnedTerminal): void {
    sessions.delete(session.descriptor.id)
    const sessionIds = ownerSessionIds.get(session.owner.id)
    sessionIds?.delete(session.descriptor.id)
    if (sessionIds?.size === 0) ownerSessionIds.delete(session.owner.id)
  }

  function getOwnedSession(owner: TerminalOwner, sessionId: string): OwnedTerminal | null {
    const session = sessions.get(sessionId)
    return session?.owner.id === owner.id ? session : null
  }

  function requireOwnedSession(owner: TerminalOwner, sessionId: string): OwnedTerminal {
    const normalizedId = normalizeTerminalSessionId(sessionId)
    const session = normalizedId ? getOwnedSession(owner, normalizedId) : null
    if (!session) throw new Error('Workspace terminal session is unavailable')
    return session
  }
}

export function registerWorkspaceTerminalIpc(
  ipcMain: Pick<IpcMain, 'handle' | 'on'>,
  service: WorkspaceTerminalService
): void {
  ipcMain.handle(
    WORKSPACE_TERMINAL_CHANNELS.create,
    (event, request: CreateWorkspaceTerminalRequest) =>
      service.create(event.sender as WebContents, request)
  )
  ipcMain.handle(WORKSPACE_TERMINAL_CHANNELS.attach, (event, sessionId: string) => {
    service.attach(event.sender as WebContents, sessionId)
  })
  ipcMain.on(
    WORKSPACE_TERMINAL_CHANNELS.write,
    (event, request: WorkspaceTerminalWriteRequest) => {
      service.write(event.sender as WebContents, request)
    }
  )
  ipcMain.on(
    WORKSPACE_TERMINAL_CHANNELS.resize,
    (event, request: WorkspaceTerminalResizeRequest) => {
      service.resize(event.sender as WebContents, request)
    }
  )
  ipcMain.handle(WORKSPACE_TERMINAL_CHANNELS.close, (event, sessionId: string) => {
    service.close(event.sender as WebContents, sessionId)
  })
  ipcMain.handle(WORKSPACE_TERMINAL_CHANNELS.closeAll, (event) => {
    service.closeAll(event.sender as WebContents)
  })
}

function requireTerminalDimensions(cols: unknown, rows: unknown): { cols: number; rows: number } {
  const dimensions = normalizeTerminalDimensions(cols, rows)
  if (!dimensions) throw new Error('Workspace terminal dimensions are invalid')
  return dimensions
}

function resolveTerminalCwd(candidate: unknown, fallback: string): string {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 8192) {
    return fallback
  }
  try {
    return statSync(candidate).isDirectory() ? candidate : fallback
  } catch {
    return fallback
  }
}

function resolveTerminalShell(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): { file: string; args: string[] } {
  if (platform === 'win32') {
    return { file: env.ComSpec || env.COMSPEC || 'powershell.exe', args: [] }
  }
  const configuredShell = env.SHELL
  const file = configuredShell && existsSync(configuredShell)
    ? configuredShell
    : platform === 'darwin'
      ? '/bin/zsh'
      : '/bin/sh'
  return { file, args: ['-l'] }
}

function createTerminalEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') result[key] = value
  }
  result.TERM = 'xterm-256color'
  result.COLORTERM = 'truecolor'
  result.TERM_PROGRAM = 'Tylina'
  return result
}
