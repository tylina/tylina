import { describe, expect, test } from 'vitest'

import {
  createWorkspaceState,
  type DocumentNode,
  type SourceCommandPlan
} from '../index'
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
        'figure'
      ])
      expect(flattenNodes(nodes).every(
        (node) => node.sourceRevision === workspace.sourceRevision
      )).toBe(true)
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

      const duplicatePlan = await client.prepareDocumentNodeDuplicate({
        workspace,
        filePath: mainFilePath,
        nodeId: nodes[0].id
      })
      expect(duplicatePlan).not.toBeNull()
      const duplicated = applyPlan(source, duplicatePlan!)
      expect(duplicated).toBe(
        '😀 Intro\n\n😀 Intro\n\n#let answer = 42\n\n= Heading\n\n#figure([Body])\n'
      )
      expect(duplicated.slice(
        duplicatePlan!.selectionStartOffset,
        duplicatePlan!.selectionEndOffset
      )).toBe('😀 Intro')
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

  test('maps compiled aliases in a multi-file workspace and safely moves chapter nodes', async () => {
    const chapterFilePath = '/workspace/chapter.typ'
    const mainSource = '= Main\n\n#include "chapter.typ"\n'
    const chapterSource = `#let panel = figure

#let grid = table

= Chapter

Intro paragraph.

#let trailing = 7

#panel(
  grid(columns: 1, [Cell]),
  caption: [Caption],
)
`
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: {
          [mainFilePath]: mainSource,
          [chapterFilePath]: chapterSource
        }
      }),
      sourceRevision: 11
    }
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const mainNodes = await client.documentNodes({ workspace, filePath: mainFilePath })
      const chapterNodes = await client.documentNodes({ workspace, filePath: chapterFilePath })
      expect(mainNodes.map((node) => node.kind)).toEqual(['heading', 'include'])
      expect(chapterNodes.map((node) => node.kind)).toEqual([
        'binding',
        'binding',
        'heading',
        'paragraph',
        'binding',
        'figure'
      ])

      const figure = flattenNodes(chapterNodes).find((node) => node.kind === 'figure')!
      const table = flattenNodes(figure.children).find((node) => node.kind === 'table')!
      expect(table).toMatchObject({ movable: false, parentId: figure.id })
      expect(chapterSource.slice(table.range.start.offset, table.range.end.offset))
        .toContain('grid(columns: 1')

      const prefix = await client.documentPrefixRange({
        workspace,
        filePath: chapterFilePath
      })
      const trailingBinding = chapterNodes.filter((node) => node.kind === 'binding').at(-1)!
      expect(prefix.end.offset).toBeLessThanOrEqual(trailingBinding.range.start.offset)
      const trailingTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: chapterFilePath,
        offset: trailingBinding.range.start.offset,
        context: {
          selectedStartOffset: trailingBinding.range.start.offset,
          selectedEndOffset: trailingBinding.range.end.offset,
          originStartOffset: trailingBinding.range.start.offset,
          originEndOffset: trailingBinding.range.end.offset,
          direction: 'right',
          intent: 'select'
        }
      })
      expect(trailingTarget?.kind).toBe('invisibleSource')
      const figureTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: chapterFilePath,
        offset: figure.range.start.offset,
        context: {
          selectedStartOffset: figure.range.start.offset,
          selectedEndOffset: figure.range.end.offset,
          originStartOffset: figure.range.start.offset,
          originEndOffset: figure.range.end.offset,
          direction: 'right',
          intent: 'select'
        }
      })
      expect(figureTarget?.kind).toBe('visibleStructure')

      await expect(client.prepareDocumentNodeMove({
        workspace,
        filePath: chapterFilePath,
        nodeId: mainNodes[0].id,
        targetId: mainNodes[1].id,
        position: 'after'
      })).resolves.toBeNull()

      const heading = chapterNodes.find((node) => node.kind === 'heading')!
      const paragraph = chapterNodes.find((node) => node.kind === 'paragraph')!
      const plan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: chapterFilePath,
        nodeId: heading.id,
        targetId: paragraph.id,
        position: 'after'
      })
      expect(plan).not.toBeNull()
      const movedChapterSource = applyPlan(chapterSource, plan!)
      expect(movedChapterSource.indexOf('Intro paragraph.'))
        .toBeLessThan(movedChapterSource.indexOf('= Chapter'))

      const movedWorkspace = {
        ...workspace,
        files: {
          ...workspace.files,
          [chapterFilePath]: { path: chapterFilePath, contents: movedChapterSource }
        },
        sourceRevision: workspace.sourceRevision + 1
      }
      await expect(client.validateWorkspace({ workspace: movedWorkspace }))
        .resolves.toEqual({ valid: true })
      const movedNodes = await client.documentNodes({
        workspace: movedWorkspace,
        filePath: chapterFilePath
      })
      expect(flattenNodes(movedNodes).every(
        (node) => node.sourceRevision === movedWorkspace.sourceRevision
      )).toBe(true)
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function flattenNodes(nodes: DocumentNode[]): DocumentNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children)])
}

function applyPlan(source: string, plan: SourceCommandPlan): string {
  let result = source
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    result = result.slice(0, edit.startOffset) + edit.replacement + result.slice(edit.endOffset)
  }
  return result
}
