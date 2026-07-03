import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState,
  resolveSourceRangeForHit
} from '../index'
import { createTinymistSidecarProvider } from './tinymist-sidecar-provider'

const repoRootPath = decodeURIComponent(new URL('../../../../', import.meta.url).pathname)
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar provider', () => {
  test('maps a rendered hit back to the first repeated source word through the real sidecar', async () => {
    const source = '#set page(margin: 20pt)\nAlpha repeat repeat omega.\n'
    const firstRepeatOffset = source.indexOf('repeat')
    const secondRepeatOffset = source.lastIndexOf('repeat')

    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const provider = createTinymistSidecarProvider({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
      cwd: repoRootPath,
      workspace
    })

    const positions = await provider.renderedPositionsForSourceOffset({
      filePath: mainFilePath,
      offset: firstRepeatOffset + 2
    })
    expect(positions.length).toBeGreaterThan(0)

    const hit = createRenderedHit({
      pageIndex: positions[0].pageIndex,
      pagePoint: { x: positions[0].x, y: positions[0].y },
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision
    })
    const resolution = await resolveSourceRangeForHit({
      provider,
      hit,
      currentRenderGeneration: workspace.renderGeneration,
      currentSourceRevision: workspace.sourceRevision
    })

    expect(resolution.status).toBe('resolved')
    if (resolution.status !== 'resolved') {
      return
    }

    expect(resolution.range.filePath).toBe(mainFilePath)
    expect(resolution.range.start.path).toBe(mainFilePath)
    expect(resolution.range.end.path).toBe(mainFilePath)
    expect(resolution.range.start.offset).toBeGreaterThanOrEqual(firstRepeatOffset)
    expect(resolution.range.end.offset).toBeLessThan(secondRepeatOffset)
  }, 60_000)

  test('compiles the workspace to real SVG pages through the sidecar', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: '#set page(margin: 20pt)\n= Tylina\n\nHello real Typst render.\n'
      }
    })
    const provider = createTinymistSidecarProvider({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
      cwd: repoRootPath,
      workspace
    })

    const pages = await provider.compileToSvgPages()

    expect(pages.length).toBeGreaterThan(0)
    expect(pages[0].pageIndex).toBe(0)
    expect(pages[0].pageSize.width).toBeGreaterThan(0)
    expect(pages[0].pageSize.height).toBeGreaterThan(0)
    expect(pages[0].svg).toContain('<svg')
  }, 60_000)

  test('rejects when the sidecar returns invalid JSON', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: 'Hello.'
      }
    })
    const provider = createTinymistSidecarProvider({
      command: process.execPath,
      args: [
        '-e',
        'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write("not-json"))'
      ],
      workspace
    })

    await expect(
      rejectWithin(
        Promise.resolve(
          provider.resolveSourceRangeForHit(
            createRenderedHit({
              pageIndex: 0,
              pagePoint: { x: 1, y: 1 },
              pageSize: { width: 10, height: 10 },
              pageOffset: { x: 0, y: 0 },
              renderGeneration: workspace.renderGeneration,
              sourceRevision: workspace.sourceRevision
            })
          )
        ),
        500
      )
    ).rejects.toThrow(/invalid JSON/)
  })
})

function rejectWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('timed out waiting for sidecar rejection'))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}
