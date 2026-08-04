import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState
} from '@tylina/document-intelligence'

import { createDocumentIntelligenceService } from '../../../src/main/document-intelligence/service'

const mainFilePath = '/workspace/main.typ'

describe('desktop document intelligence request priority', () => {
  test('disposes temporary constructor analysis without blocking the primary process', async () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'tylina-sidecar-priority-'))
    const sidecarPath = join(fixtureRoot, 'disposable-sidecar.mjs')
    const launchLogPath = join(fixtureRoot, 'launches')
    writeFileSync(
      sidecarPath,
      [
        "import { appendFileSync } from 'node:fs'",
        "import { createInterface } from 'node:readline'",
        'const lines = createInterface({ input: process.stdin })',
        'let announced = false',
        'for await (const line of lines) {',
        '  const request = JSON.parse(line)',
        '  if (!announced) {',
        '    appendFileSync(process.argv[2], JSON.stringify({',
        '      pid: process.pid,',
        '      kind: request.query.kind',
        '    }) + "\\n")',
        '    announced = true',
        '  }',
        "  if (request.query.kind === 'discoverSlideConstructors') {",
        '    await new Promise((resolve) => setTimeout(resolve, 900))',
        '  }',
        "  const result = request.query.kind === 'discoverSlideConstructors'",
        '    ? { slideConstructors: [] }',
        '    : {',
        '        documentHitTarget: {',
        '          hitRange: {',
        `            filePath: ${JSON.stringify(mainFilePath)},`,
        `            start: { path: ${JSON.stringify(mainFilePath)}, line: 0, column: 0, offset: 0 },`,
        `            end: { path: ${JSON.stringify(mainFilePath)}, line: 0, column: 1, offset: 1 }`,
        '          },',
        '          target: {',
        "            kind: 'text',",
        '            range: {',
        `              filePath: ${JSON.stringify(mainFilePath)},`,
        `              start: { path: ${JSON.stringify(mainFilePath)}, line: 0, column: 0, offset: 0 },`,
        `              end: { path: ${JSON.stringify(mainFilePath)}, line: 0, column: 0, offset: 0 }`,
        '            }',
        '          }',
        '        }',
        '      }',
        '  process.stdout.write(JSON.stringify({ id: request.id, result }) + "\\n")',
        '}'
      ].join('\n')
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'A' }
    })
    const service = createDocumentIntelligenceService({
      command: process.execPath,
      args: [sidecarPath, launchLogPath]
    })
    const hit = createRenderedHit({
      pageIndex: 0,
      pagePoint: { x: 1, y: 1 },
      pageSize: { width: 10, height: 10 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision
    })

    try {
      const analysis = service.discoverSlideConstructors({
        workspace,
        filePath: mainFilePath,
        candidates: [],
        afterLogicalSlideIndex: null
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      const interactiveTarget = service.documentTargetForHit({
        workspace,
        hit,
        mode: 'nearest'
      })

      await expect(
        Promise.race([
          analysis.then(() => 'analysis'),
          interactiveTarget.then(() => 'interactive-target')
        ])
      ).resolves.toBe('interactive-target')
      await expect(interactiveTarget).resolves.toMatchObject({
        target: { kind: 'text' }
      })
      await expect(analysis).resolves.toEqual([])
      const launches = readFileSync(launchLogPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { pid: number; kind: string })
      expect(launches).toHaveLength(2)
      const analysisLaunch = launches.find(
        (launch) => launch.kind === 'discoverSlideConstructors'
      )
      const primaryLaunch = launches.find(
        (launch) => launch.kind === 'documentTargetForHit'
      )
      expect(analysisLaunch).toBeDefined()
      expect(primaryLaunch).toBeDefined()
      expect(analysisLaunch?.pid).not.toBe(primaryLaunch?.pid)
      await expect(waitForProcessExit(analysisLaunch?.pid ?? -1)).resolves.toBe(true)
      expect(isProcessRunning(primaryLaunch?.pid ?? -1)).toBe(true)
    } finally {
      service.dispose?.()
      rmSync(fixtureRoot, { recursive: true, force: true })
    }
  })

  test('replaces and disposes obsolete constructor analysis', async () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'tylina-sidecar-replace-'))
    const sidecarPath = join(fixtureRoot, 'replaceable-sidecar.mjs')
    const launchLogPath = join(fixtureRoot, 'launches')
    writeFileSync(
      sidecarPath,
      [
        "import { appendFileSync } from 'node:fs'",
        "import { createInterface } from 'node:readline'",
        'const lines = createInterface({ input: process.stdin })',
        'for await (const line of lines) {',
        '  const request = JSON.parse(line)',
        '  appendFileSync(process.argv[2], `${process.pid}\\n`)',
        '  await new Promise((resolve) => setTimeout(resolve, 900))',
        '  process.stdout.write(JSON.stringify({',
        '    id: request.id,',
        '    result: { slideConstructors: [] }',
        '  }) + "\\n")',
        '}'
      ].join('\n')
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'A' }
    })
    const service = createDocumentIntelligenceService({
      command: process.execPath,
      args: [sidecarPath, launchLogPath]
    })

    try {
      const first = service.discoverSlideConstructors({
        workspace,
        filePath: mainFilePath,
        candidates: [],
        afterLogicalSlideIndex: 0
      }).then(
        () => 'resolved',
        () => 'rejected'
      )
      const firstPid = await waitForLoggedPid(launchLogPath)
      expect(isProcessRunning(firstPid)).toBe(true)
      const second = service.discoverSlideConstructors({
        workspace,
        filePath: mainFilePath,
        candidates: [],
        afterLogicalSlideIndex: 1
      })

      await expect(first).resolves.toBe('rejected')
      await expect(second).resolves.toEqual([])
      const pids = readFileSync(launchLogPath, 'utf8')
        .trim()
        .split('\n')
        .map(Number)
      expect(new Set(pids).size).toBe(2)
      await expect(Promise.all(pids.map(waitForProcessExit))).resolves.toEqual([
        true,
        true
      ])
    } finally {
      service.dispose?.()
      rmSync(fixtureRoot, { recursive: true, force: true })
    }
  })

  test('disposes active constructor analysis with the service', async () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'tylina-sidecar-dispose-'))
    const sidecarPath = join(fixtureRoot, 'long-analysis-sidecar.mjs')
    const launchLogPath = join(fixtureRoot, 'launches')
    writeFileSync(
      sidecarPath,
      [
        "import { appendFileSync } from 'node:fs'",
        "import { createInterface } from 'node:readline'",
        'const lines = createInterface({ input: process.stdin })',
        'for await (const line of lines) {',
        '  const request = JSON.parse(line)',
        '  appendFileSync(process.argv[2], `${process.pid}\\n`)',
        '  await new Promise((resolve) => setTimeout(resolve, 10_000))',
        '  process.stdout.write(JSON.stringify({',
        '    id: request.id,',
        '    result: { slideConstructors: [] }',
        '  }) + "\\n")',
        '}'
      ].join('\n')
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'A' }
    })
    const service = createDocumentIntelligenceService({
      command: process.execPath,
      args: [sidecarPath, launchLogPath]
    })

    try {
      const analysis = service.discoverSlideConstructors({
        workspace,
        filePath: mainFilePath,
        candidates: [],
        afterLogicalSlideIndex: null
      }).then(
        () => 'resolved',
        () => 'rejected'
      )
      const pid = await waitForLoggedPid(launchLogPath)
      expect(isProcessRunning(pid)).toBe(true)

      service.dispose?.()

      await expect(analysis).resolves.toBe('rejected')
      await expect(waitForProcessExit(pid)).resolves.toBe(true)
    } finally {
      service.dispose?.()
      rmSync(fixtureRoot, { recursive: true, force: true })
    }
  })
})

async function waitForLoggedPid(path: string): Promise<number> {
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline) {
    try {
      const pid = Number(readFileSync(path, 'utf8').trim().split('\n')[0])
      if (Number.isInteger(pid) && pid > 0) return pid
    } catch {
      // The child has not written its launch record yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('Timed out waiting for sidecar launch')
}

async function waitForProcessExit(pid: number): Promise<boolean> {
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline) {
    if (!isProcessRunning(pid)) return true
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return !isProcessRunning(pid)
}

function isProcessRunning(pid: number): boolean {
  if (pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
