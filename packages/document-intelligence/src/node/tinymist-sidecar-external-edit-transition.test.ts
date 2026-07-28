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
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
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
