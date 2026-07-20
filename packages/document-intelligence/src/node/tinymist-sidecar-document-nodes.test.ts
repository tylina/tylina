import { describe, expect, test } from 'vitest'

import { createWorkspaceState, type SourceCommandPlan } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = decodeURIComponent(new URL('../../../../', import.meta.url).pathname)
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar document nodes', () => {
  test('projects AST nodes and moves siblings with UTF-16 editor offsets', async () => {
    const source = '😀 Intro\n\n#let answer = 42\n\n= Heading\n\n#figure([Body])\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const nodes = await client.documentNodes({ workspace, filePath: mainFilePath })
      expect(nodes.map((node) => node.kind)).toEqual([
        'paragraph',
        'binding',
        'heading',
        'code'
      ])
      expect(nodes[1].range.start.offset).toBe(source.indexOf('#let'))
      expect(nodes[3].children[0]).toMatchObject({
        kind: 'content',
        movable: false,
        children: [{ kind: 'paragraph', preview: 'Body' }]
      })

      const plan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: nodes[2].id,
        targetId: nodes[0].id,
        position: 'before'
      })
      expect(plan).not.toBeNull()
      const moved = applyPlan(source, plan!)
      expect(moved).toBe('= Heading\n\n😀 Intro\n\n#let answer = 42\n\n#figure([Body])\n')
      expect(moved.slice(plan!.selectionStartOffset, plan!.selectionEndOffset))
        .toBe('= Heading')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('returns a movable error node even when the document does not compile', async () => {
    const source = 'Before\n\n#(\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      await expect(client.documentNodes({ workspace, filePath: mainFilePath }))
        .resolves.toMatchObject([
          { kind: 'paragraph', preview: 'Before' },
          { kind: 'error', preview: '#(', movable: true }
        ])
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function applyPlan(source: string, plan: SourceCommandPlan): string {
  let result = source
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    result = result.slice(0, edit.startOffset) + edit.replacement + result.slice(edit.endOffset)
  }
  return result
}
