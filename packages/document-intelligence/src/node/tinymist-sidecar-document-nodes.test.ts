import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createWorkspaceState,
  type DocumentNode,
  type SourceCommandPlan
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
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
      expect(nodes[2].heading).toEqual({
        level: 1,
        title: 'Heading'
      })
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

      const contentPlan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: nodes[0].id,
        targetId: nodes[3].children[0].id,
        position: 'inside'
      })
      expect(contentPlan).not.toBeNull()
      const movedIntoContent = applyPlan(source, contentPlan!)
      expect(movedIntoContent).toContain('#figure([Body\n\n😀 Intro])')
      expect(movedIntoContent.slice(
        contentPlan!.selectionStartOffset,
        contentPlan!.selectionEndOffset
      )).toBe('😀 Intro')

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

  test('moves compiled positional and adjacent content arguments within their AST scopes', async () => {
    const source = [
      '#let lesson-tag(body, color: black) = body',
      '#let cols(..children) = children.pos().join()',
      '',
      '#stack(',
      '  dir: ltr,',
      '  spacing: 0.5em,',
      '  lesson-tag([Planar]),',
      '  lesson-tag([NP-hard]),',
      '  lesson-tag([Scheduling]),',
      ')',
      '',
      '#cols[col 1][col 2]',
      '',
      '#cols[only]'
    ].join('\n')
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
      const movableArguments = flattenNodes(nodes).filter(
        (node) => node.kind === 'argument' && node.movable
      )
      expect(movableArguments.map((node) => node.preview)).toEqual([
        'lesson-tag([Planar])',
        'lesson-tag([NP-hard])',
        'lesson-tag([Scheduling])'
      ])
      expect(movableArguments.every(
        (node) => node.duplicable && !node.insertableBelow
      )).toBe(true)
      expect(movableArguments[0].argument).toMatchObject({
        kind: 'positional',
        valuePreview: 'lesson-tag([Planar])'
      })
      expect(source.slice(
        movableArguments[0].argument!.valueRange.start.offset,
        movableArguments[0].argument!.valueRange.end.offset
      )).toBe('lesson-tag([Planar])')

      const spacing = flattenNodes(nodes).find(
        (node) => node.preview === 'spacing: 0.5em'
      )!
      expect(spacing.argument).toMatchObject({
        kind: 'named',
        name: 'spacing',
        valuePreview: '0.5em'
      })
      expect(source.slice(
        spacing.argument!.valueRange.start.offset,
        spacing.argument!.valueRange.end.offset
      )).toBe('0.5em')

      const movePlan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: movableArguments[0].id,
        targetId: movableArguments[2].id,
        position: 'after'
      })
      expect(movePlan).not.toBeNull()
      const moved = applyPlan(source, movePlan!)
      expect(moved.indexOf('NP-hard')).toBeLessThan(moved.indexOf('Scheduling'))
      expect(moved.indexOf('Scheduling')).toBeLessThan(moved.indexOf('Planar'))

      const cols = nodes.find((node) => node.preview.startsWith('#cols'))!
      const contentArguments = cols.children.filter(
        (node) => node.kind === 'content' && node.movable
      )
      expect(contentArguments.map((node) => node.preview)).toEqual(['[col 1]', '[col 2]'])
      expect(contentArguments[0].moveScope).toBe(contentArguments[1].moveScope)
      expect(contentArguments.every(
        (node) => node.duplicable && !node.insertableBelow
      )).toBe(true)

      const insidePlan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: contentArguments[0].id,
        targetId: contentArguments[1].id,
        position: 'inside'
      })
      expect(insidePlan).not.toBeNull()
      expect(applyPlan(source, insidePlan!)).toContain(
        '#cols[col 2\n\n[col 1]]'
      )

      const duplicatePlan = await client.prepareDocumentNodeDuplicate({
        workspace,
        filePath: mainFilePath,
        nodeId: contentArguments[1].id
      })
      expect(duplicatePlan).not.toBeNull()
      expect(applyPlan(source, duplicatePlan!)).toContain(
        '#cols[col 1][col 2][col 2]'
      )

      const single = nodes.find((node) => node.preview === '#cols[only]')!.children[0]
      expect(single).toMatchObject({
        kind: 'content',
        movable: false,
        duplicable: true,
        insertableBelow: false
      })
      const singleDuplicatePlan = await client.prepareDocumentNodeDuplicate({
        workspace,
        filePath: mainFilePath,
        nodeId: single.id
      })
      expect(singleDuplicatePlan).not.toBeNull()
      expect(applyPlan(source, singleDuplicatePlan!)).toContain('#cols[only][only]')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('changes list hierarchy only for provider-confirmed node identities', async () => {
    const source = '- 😀 Parent\n- Child\n  - Grandchild\n- Tail'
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
      const child = nodes[1]
      const grandchild = child.children.find((node) => node.kind === 'bulletItem')!
      const indentPlan = await client.prepareDocumentNodeHierarchyChange({
        workspace,
        filePath: mainFilePath,
        nodeId: child.id,
        direction: 'indent'
      })
      expect(indentPlan).not.toBeNull()
      expect(applyPlan(source, indentPlan!)).toBe(
        '- 😀 Parent\n  - Child\n    - Grandchild\n- Tail'
      )

      const outdentPlan = await client.prepareDocumentNodeHierarchyChange({
        workspace,
        filePath: mainFilePath,
        nodeId: grandchild.id,
        direction: 'outdent'
      })
      expect(outdentPlan).not.toBeNull()
      expect(applyPlan(source, outdentPlan!)).toBe(
        '- 😀 Parent\n- Child\n- Grandchild\n- Tail'
      )

      await expect(client.prepareDocumentNodeHierarchyChange({
        workspace,
        filePath: mainFilePath,
        nodeId: nodes[0].id,
        direction: 'indent'
      })).resolves.toBeNull()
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

  test('keeps complex structural nodes selectable and edits only within syntax containers', async () => {
    const source = `${'= '}

- Parent
  - Nested
- Sibling

/ Term: Meaning

\`\`\`typ
raw content
\`\`\`

#figure(
  rect(width: 40pt, height: 20pt),
  caption: [Caption text],
)
`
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
        'heading',
        'bulletItem',
        'bulletItem',
        'termItem',
        'raw',
        'figure'
      ])

      const allNodes = flattenNodes(nodes)
      const emptyHeading = nodes[0]
      const parentItem = nodes[1]
      const siblingItem = nodes[2]
      const nestedItem = allNodes.find((node) =>
        node.kind === 'bulletItem' && node.preview === '- Nested'
      )!
      const term = nodes[3]
      const raw = nodes[4]
      const figure = nodes[5]
      const caption = allNodes.find((node) => node.preview === 'Caption text')!

      expect(emptyHeading.preview).toBe('=')
      expect(nestedItem.parentId).toBe(parentItem.id)
      expect(caption).toMatchObject({ kind: 'paragraph', movable: true })
      expect(caption.parentId).toBeDefined()

      for (const node of [emptyHeading, parentItem, siblingItem, term, raw, figure]) {
        const target = await client.documentTargetForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset: node.range.start.offset,
          context: selectionContext(node)
        })
        expect(target, `${node.kind} should resolve a Document target`).not.toBeNull()
      }
      const emptyHeadingTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: emptyHeading.range.start.offset,
        context: selectionContext(emptyHeading)
      })
      expect(emptyHeadingTarget?.kind).toBe('invisibleSource')

      for (const node of [parentItem, siblingItem, term, raw, figure, caption]) {
        const target = await client.documentTargetForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset: node.range.start.offset,
          context: selectionContext(node)
        })
        expect(target?.kind, `${node.kind} should be visible to a Source Lens`)
          .not.toBe('invisibleSource')
        const anchorRange = target!.kind === 'text' ? node.range : target!.range
        const boxes = await client.renderedSelectionBoxesForSourceRange({
          workspace,
          filePath: anchorRange.filePath,
          startOffset: anchorRange.start.offset,
          endOffset: anchorRange.end.offset
        })
        expect(boxes, `${node.kind} ${node.preview} should have Lens anchor boxes`)
          .not.toHaveLength(0)
      }

      const duplicatePlan = await client.prepareDocumentNodeDuplicate({
        workspace,
        filePath: mainFilePath,
        nodeId: nestedItem.id
      })
      expect(duplicatePlan).not.toBeNull()
      expect(applyPlan(source, duplicatePlan!)).toContain(
        '- Parent\n  - Nested\n  - Nested\n- Sibling'
      )

      const movePlan = await client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: siblingItem.id,
        targetId: parentItem.id,
        position: 'before'
      })
      expect(movePlan).not.toBeNull()
      expect(applyPlan(source, movePlan!)).toContain(
        '- Sibling\n- Parent\n  - Nested'
      )

      await expect(client.prepareDocumentNodeMove({
        workspace,
        filePath: mainFilePath,
        nodeId: nestedItem.id,
        targetId: term.id,
        position: 'after'
      })).resolves.toBeNull()
      const captionDuplicatePlan = await client.prepareDocumentNodeDuplicate({
        workspace,
        filePath: mainFilePath,
        nodeId: caption.id
      })
      expect(captionDuplicatePlan).not.toBeNull()
      expect(applyPlan(source, captionDuplicatePlan!)).toContain(
        'caption: [Caption text\n\nCaption text]'
      )

      const insertBelowPlan = await client.prepareSourceCommand({
        workspace,
        source,
        startOffset: raw.range.start.offset,
        endOffset: raw.range.end.offset,
        command: 'insertParagraphBelow'
      })
      expect(insertBelowPlan).not.toBeNull()
      expect(applyPlan(source, insertBelowPlan!)).toContain(
        'raw content\n```\n\n\n\n#figure'
      )

      const deletePlan = await client.prepareSourceCommand({
        workspace,
        source,
        startOffset: term.range.start.offset,
        endOffset: term.range.end.offset,
        command: 'deleteBlock'
      })
      expect(deletePlan).not.toBeNull()
      const deletedSource = applyPlan(source, deletePlan!)
      expect(deletedSource).not.toContain('/ Term: Meaning')
      await expect(client.validateWorkspace({
        workspace: createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: deletedSource }
        })
      })).resolves.toEqual({ valid: true })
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

function selectionContext(node: DocumentNode) {
  return {
    selectedStartOffset: node.range.start.offset,
    selectedEndOffset: node.range.end.offset,
    originStartOffset: node.range.start.offset,
    originEndOffset: node.range.end.offset,
    direction: 'right' as const,
    intent: 'select' as const
  }
}
