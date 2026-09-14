import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createExternalEditTransitionPlan,
  createWorkspaceState
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist external edit transitions', () => {
  test('types nested-content frames and maps only the edited page', async () => {
    const beforeSource = '#set page(width: 600pt, height: 420pt)\n#let slide(body) = { pagebreak(weak: true); block(body) }\n#slide[= First page\nKeep this page.]\n#slide[= Second page\nKeep this too.]\n#slide[= Third page\nChange this sentence.]\n'
    const afterSource = beforeSource.replace('Change this sentence.', 'The Agent updated this sentence.')
    const client = createTinymistSidecarClient({
      command: process.env.TYLINA_TINYMIST_SIDECAR ?? 'cargo',
      args: process.env.TYLINA_TINYMIST_SIDECAR ? ['--serve'] : ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
    try {
      const beforeWorkspace = createWorkspace(beforeSource, 0), afterWorkspace = createWorkspace(afterSource, 1)
      const beforeNodes = await client.documentNodes({ workspace: beforeWorkspace, filePath: mainFilePath })
      const afterNodes = await client.documentNodes({ workspace: afterWorkspace, filePath: mainFilePath })
      const plan = createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, additionStyle: 'typing' })
      expect(plan.frames.length).toBeGreaterThan(5)
      expect(plan.frames.every((frame) => frame.typing)).toBe(true)
      for (const [index, frame] of plan.frames.entries()) {
        await expect(client.compileToSvgPages({ workspace: createWorkspace(frame.source, index + 2) })).resolves.toBeDefined()
      }
      const final = plan.frames.at(-1)!
      const boxes = await client.renderedSelectionBoxesForSourceRange({ workspace: afterWorkspace, filePath: mainFilePath,
        startOffset: final.focus.startOffset, endOffset: final.focus.endOffset })
      expect([...new Set(boxes.map((box) => box.pageIndex))]).toEqual([2])
      const departing = plan.frames.find((frame) => frame.previousFocus)?.previousFocus
      expect(departing).toBeDefined()
      const removed = await client.renderedSelectionBoxesForSourceRange({ workspace: beforeWorkspace, filePath: mainFilePath,
        startOffset: departing!.startOffset, endOffset: departing!.endOffset })
      expect([...new Set(removed.map((box) => box.pageIndex))]).toEqual([2])
    } finally { client.dispose() }
  }, 30_000)

  test('plans provider AST blocks and compiles every staged frame', async () => {
    const beforeSource = [
      '#set page(width: 320pt, height: 220pt, margin: 20pt)',
      '',
      '= Collaboration',
      '',
      'Old paragraph.',
      '',
      '#block[Old nested content.]',
      '',
      'Stable tail.'
    ].join('\n')
    const afterSource = [
      '#set page(width: 320pt, height: 220pt, margin: 20pt)',
      '',
      '= Collaboration updated',
      '',
      'New paragraph.',
      '',
      '#block[New nested content.]',
      '',
      'Stable tail.'
    ].join('\n')
    const beforeWorkspace = createWorkspace(beforeSource, 0)
    const afterWorkspace = createWorkspace(afterSource, 1)
    const client = createTinymistSidecarClient({
      command: process.env.TYLINA_TINYMIST_SIDECAR ?? 'cargo',
      args: process.env.TYLINA_TINYMIST_SIDECAR ? ['--serve'] : ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const [beforeNodes, afterNodes] = await Promise.all([
        client.documentNodes({ workspace: beforeWorkspace, filePath: mainFilePath }),
        client.documentNodes({ workspace: afterWorkspace, filePath: mainFilePath })
      ])
      const plan = createExternalEditTransitionPlan({
        beforeSource,
        afterSource,
        beforeNodes,
        afterNodes
      })

      expect(plan.frames.length).toBeGreaterThan(1)
      expect(plan.frames.at(-1)?.source).toBe(afterSource)
      for (const [index, frame] of plan.frames.entries()) {
        await expect(client.compileToSvgPages({
          workspace: createWorkspace(frame.source, index + 2)
        })).resolves.toHaveLength(1)
      }

      const typingBeforeSource = [
        '#set page(width: 320pt, height: 220pt, margin: 20pt)',
        '',
        '= Collaboration',
        '',
        'Stable paragraph.'
      ].join('\n')
      const typingAfterSource = `${typingBeforeSource}\n\nCodex writes here.`
      const [typingBeforeNodes, typingAfterNodes] = await Promise.all([
        client.documentNodes({
          workspace: createWorkspace(typingBeforeSource, 20),
          filePath: mainFilePath
        }),
        client.documentNodes({
          workspace: createWorkspace(typingAfterSource, 21),
          filePath: mainFilePath
        })
      ])
      const typingPlan = createExternalEditTransitionPlan({
        beforeSource: typingBeforeSource,
        afterSource: typingAfterSource,
        beforeNodes: typingBeforeNodes,
        afterNodes: typingAfterNodes,
        additionStyle: 'typing',
        maxFrames: 32
      })

      expect(typingPlan.frames.length).toBeGreaterThan(5)
      expect(typingPlan.frames.every((frame) => frame.typing)).toBe(true)
      for (const [index, frame] of typingPlan.frames.entries()) {
        await expect(client.compileToSvgPages({
          workspace: createWorkspace(frame.source, index + 30)
        })).resolves.toHaveLength(1)
      }
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function createWorkspace(source: string, sourceRevision: number) {
  return {
    ...createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    }),
    sourceRevision
  }
}
