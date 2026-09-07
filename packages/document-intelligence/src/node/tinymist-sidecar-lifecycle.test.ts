import {
  mkdtempSync,
  readFileSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const mainFilePath = '/workspace/main.typ'
const workspace = createWorkspaceState({
  rootPath: '/workspace',
  mainFilePath,
  files: { [mainFilePath]: 'Hello.' }
})

describe('Tinymist sidecar lifecycle', () => {
  test('restarts an exited process and replays the pending request', async () => {
    const fixture = createLaunchCounter()
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', launchCountingSidecarScript, fixture.counterPath, '2', 'success']
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).resolves.toHaveLength(1)
      expect(fixture.launchCount()).toBe(3)
    } finally {
      client.dispose()
      fixture.dispose()
    }
  })

  test('stops after the configured restart limit', async () => {
    const fixture = createLaunchCounter()
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', launchCountingSidecarScript, fixture.counterPath, '10', 'success'],
      restartAttempts: 2
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).rejects.toThrow(
        'Tinymist sidecar failed after 3 attempts'
      )
      expect(fixture.launchCount()).toBe(3)
    } finally {
      client.dispose()
      fixture.dispose()
    }
  })

  test('does not restart for a sidecar domain error response', async () => {
    const fixture = createLaunchCounter()
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', launchCountingSidecarScript, fixture.counterPath, '0', 'error']
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).rejects.toThrow(
        'failed to compile Typst source'
      )
      expect(fixture.launchCount()).toBe(1)
    } finally {
      client.dispose()
      fixture.dispose()
    }
  })

  test('explicit cancellation kills pending process work without automatic replay and the next query restarts', async () => {
    const operations: Array<{ cancel(): void }> = []
    const finish = vi.fn()
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', 'process.stdin.resume(); setInterval(() => {}, 1000)'],
      observeOperation(operation) { operations.push(operation); return finish }
    })
    try {
      const first = expect(client.compileToSvgPages({ workspace })).rejects.toMatchObject({ name: 'AbortError' })
      const queued = expect(client.validateWorkspace({ workspace })).rejects.toMatchObject({ name: 'AbortError' })
      operations[0].cancel()
      await Promise.all([first, queued])
      expect(operations).toHaveLength(2)
      expect(finish).toHaveBeenCalledTimes(2)
      const next = expect(client.compileToSvgPages({ workspace })).rejects.toMatchObject({ name: 'AbortError' })
      operations[0].cancel() // Old cancellation does not own the next process.
      expect(finish).toHaveBeenCalledTimes(2)
      operations[2].cancel()
      await next
    } finally { client.dispose() }
  })

  test('reports opt-in request timing without changing the response', async () => {
    const fixture = createLaunchCounter()
    const performanceObserver = vi.fn()
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', launchCountingSidecarScript, fixture.counterPath, '0', 'success'],
      performanceObserver
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).resolves.toHaveLength(1)
      expect(performanceObserver).toHaveBeenCalledWith({
        sequence: 1,
        queryKind: 'compileToSvgPages',
        sourceRevision: workspace.sourceRevision,
        startedAtMs: expect.any(Number),
        completedAtMs: expect.any(Number),
        durationMs: expect.any(Number),
        succeeded: true
      })
    } finally {
      client.dispose()
      fixture.dispose()
    }
  })

})

function createLaunchCounter(): {
  counterPath: string
  launchCount(): number
  dispose(): void
} {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-sidecar-lifecycle-'))
  const counterPath = join(directory, 'launch-count')
  return {
    counterPath,
    launchCount: () => Number(readFileSync(counterPath, 'utf8')),
    dispose: () => rmSync(directory, { recursive: true, force: true })
  }
}

const launchCountingSidecarScript = String.raw`
  const fs = require('node:fs')
  const readline = require('node:readline')
  const counterPath = process.argv[1]
  const failuresBeforeServing = Number(process.argv[2])
  const responseKind = process.argv[3]
  let launchCount = 0
  try { launchCount = Number(fs.readFileSync(counterPath, 'utf8')) }
  catch {}
  launchCount += 1
  fs.writeFileSync(counterPath, String(launchCount))
  if (launchCount <= failuresBeforeServing) process.exit(17)

  const input = readline.createInterface({ input: process.stdin })
  input.on('line', (line) => {
    const request = JSON.parse(line)
    const response = responseKind === 'error'
      ? { id: request.id, error: 'failed to compile Typst source' }
      : {
          id: request.id,
          result: {
            pages: [{
              pageIndex: 0,
              pageSize: { width: 10, height: 20 },
              svg: '<svg></svg>'
            }]
          }
        }
    process.stdout.write(JSON.stringify(response) + '\n')
  })
`
