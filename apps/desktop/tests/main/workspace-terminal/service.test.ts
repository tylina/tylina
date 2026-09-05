import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IPty } from 'node-pty'
import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceTerminalService } from '../../../src/main/workspace-terminal/service'
import { WORKSPACE_TERMINAL_CHANNELS } from '@tylina/editor-host/workspace-terminal'

describe('workspace terminal service', () => {
  test('buffers ordered PTY output until the renderer surface attaches', () => {
    const fixture = createFixture()
    const descriptor = fixture.service.create(fixture.owner, {
      workspaceRootPath: '/tmp',
      cols: 90,
      rows: 30
    })

    fixture.pty.emitData('first')
    fixture.pty.emitData(' second')
    expect(fixture.owner.send).not.toHaveBeenCalled()

    fixture.service.attach(fixture.owner, descriptor.id)
    fixture.flush()

    expect(fixture.owner.send).toHaveBeenCalledWith(
      WORKSPACE_TERMINAL_CHANNELS.data,
      { sessionId: descriptor.id, data: 'first second' }
    )
  })

  test('keeps input and resize operations scoped to their owning window', () => {
    const fixture = createFixture()
    const descriptor = fixture.service.create(fixture.owner, {
      workspaceRootPath: '/tmp',
      cols: 80,
      rows: 24
    })
    const otherOwner = createOwner(2)

    fixture.service.write(fixture.owner, { sessionId: descriptor.id, data: 'codex\r' })
    fixture.service.resize(fixture.owner, { sessionId: descriptor.id, cols: 140, rows: 42 })
    fixture.service.write(otherOwner, { sessionId: descriptor.id, data: 'hidden\r' })

    expect(fixture.pty.write).toHaveBeenCalledExactlyOnceWith('codex\r')
    expect(fixture.pty.resize).toHaveBeenCalledExactlyOnceWith(140, 42)
  })

  test('reports natural process exit and kills all processes when the window closes', () => {
    const fixture = createFixture()
    const first = fixture.service.create(fixture.owner, {
      workspaceRootPath: '/missing-workspace',
      cols: 80,
      rows: 24
    })
    expect(first.cwd).toBe('/fallback-home')

    fixture.pty.emitExit(7, 0)
    expect(fixture.owner.send).toHaveBeenCalledWith(
      WORKSPACE_TERMINAL_CHANNELS.exit,
      { sessionId: first.id, exitCode: 7, signal: 0 }
    )

    const secondPty = createFakePty()
    fixture.spawnTerminal.mockReturnValueOnce(secondPty.value)
    fixture.service.create(fixture.owner, {
      workspaceRootPath: '/tmp',
      cols: 80,
      rows: 24
    })
    fixture.owner.emit('destroyed')
    expect(secondPty.kill).toHaveBeenCalledOnce()
  })

  test('opens a persisted Draft terminal in its application data directory', () => {
    const appDataPath = mkdtempSync(join(tmpdir(), 'tylina-terminal-draft-'))
    const draftsDirPath = join(appDataPath, 'drafts')
    const fixture = createFixture({ draftsDirPath })

    try {
      const descriptor = fixture.service.create(fixture.owner, {
        workspaceRootPath: '/drafts/20260727-120000',
        cols: 80,
        rows: 24
      })
      const expectedCwd = join(draftsDirPath, '20260727-120000')

      expect(descriptor.cwd).toBe(expectedCwd)
      expect(fixture.spawnTerminal).toHaveBeenCalledWith(
        '/bin/zsh',
        ['-l'],
        expect.objectContaining({ cwd: expectedCwd })
      )
    } finally {
      fixture.service.dispose()
      rmSync(appDataPath, { recursive: true, force: true })
    }
  })

  test('uses the containing directory supplied by a single-file workspace', () => {
    const directoryPath = mkdtempSync(join(tmpdir(), 'tylina-terminal-file-'))
    const fixture = createFixture()

    try {
      const descriptor = fixture.service.create(fixture.owner, {
        workspaceRootPath: directoryPath,
        cols: 80,
        rows: 24
      })

      expect(descriptor.cwd).toBe(directoryPath)
    } finally {
      fixture.service.dispose()
      rmSync(directoryPath, { recursive: true, force: true })
    }
  })
})

function createFixture({
  draftsDirPath
}: {
  draftsDirPath?: string
} = {}) {
  const pty = createFakePty()
  const spawnTerminal = vi.fn(() => pty.value)
  const owner = createOwner(1)
  const scheduled: Array<() => void> = []
  const service = createWorkspaceTerminalService({
    spawnTerminal: spawnTerminal as never,
    platform: 'darwin',
    env: { SHELL: '/bin/zsh' },
    homePath: '/fallback-home',
    draftsDirPath,
    scheduleFlush: (callback) => scheduled.push(callback)
  })
  return {
    service,
    spawnTerminal,
    owner,
    pty,
    flush() {
      while (scheduled.length > 0) scheduled.shift()?.()
    }
  }
}

function createOwner(id: number) {
  const isDestroyed = vi.fn<() => boolean>(() => false)
  const send = vi.fn<(channel: string, ...args: unknown[]) => void>()
  const emitter = new EventEmitter() as EventEmitter & {
    id: number
    isDestroyed: typeof isDestroyed
    send: typeof send
  }
  emitter.id = id
  emitter.isDestroyed = isDestroyed
  emitter.send = send
  return emitter
}

function createFakePty() {
  let dataHandler: (data: string) => void = () => undefined
  let exitHandler: (event: { exitCode: number; signal: number }) => void = () => undefined
  const write = vi.fn()
  const resize = vi.fn()
  const kill = vi.fn()
  const value = {
    pid: 100,
    process: 'zsh',
    cols: 80,
    rows: 24,
    handleFlowControl: false,
    onData(handler: (data: string) => void) {
      dataHandler = handler
      return { dispose: vi.fn() }
    },
    onExit(handler: (event: { exitCode: number; signal: number }) => void) {
      exitHandler = handler
      return { dispose: vi.fn() }
    },
    write,
    resize,
    kill,
    pause: vi.fn(),
    resume: vi.fn(),
    clear: vi.fn()
  } as unknown as IPty
  return {
    value,
    write,
    resize,
    kill,
    emitData(data: string) {
      dataHandler(data)
    },
    emitExit(exitCode: number, signal: number) {
      exitHandler({ exitCode, signal })
    }
  }
}
