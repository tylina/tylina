import { describe, expect, test } from 'vitest'

import {
  createDocumentVisualDiffPlan,
  createExternalEditTransitionPlan,
  type DocumentNode,
  type DocumentNodeKind
} from './index'

const filePath = '/workspace/main.typ'

describe('external edit transition planning', () => {
  test('describes the provider-confirmed ranges for a rendered before-and-after diff', () => {
    const beforeSource = '= Title\n\nOld paragraph.\n\nRemoved paragraph.\n'
    const afterSource = '= Title\n\nNew paragraph.\n\nAdded paragraph.\n'
    const beforeNodes = [
      node('heading', beforeSource, '= Title'),
      node('paragraph', beforeSource, 'Old paragraph.'),
      node('paragraph', beforeSource, 'Removed paragraph.')
    ]
    const afterNodes = [
      node('heading', afterSource, '= Title'),
      node('paragraph', afterSource, 'New paragraph.'),
      node('paragraph', afterSource, 'Added paragraph.')
    ]

    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })

    expect(plan.beforeRanges.map((range) => ({
      kind: range.kind,
      source: beforeSource.slice(range.startOffset, range.endOffset)
    }))).toEqual([
      { kind: 'paragraph', source: 'Old paragraph.' },
      { kind: 'paragraph', source: 'Removed paragraph.' }
    ])
    expect(plan.afterRanges.map((range) => ({
      kind: range.kind,
      source: afterSource.slice(range.startOffset, range.endOffset)
    }))).toEqual([
      { kind: 'paragraph', source: 'New paragraph.' },
      { kind: 'paragraph', source: 'Added paragraph.' }
    ])
  })

  test('shows an exact moved block on both rendered sides', () => {
    const beforeSource = 'First\n\nMoved\n\nLast\n'
    const afterSource = 'Moved\n\nFirst\n\nLast\n'
    const beforeNodes = [
      node('paragraph', beforeSource, 'First'),
      node('paragraph', beforeSource, 'Moved'),
      node('paragraph', beforeSource, 'Last')
    ]
    const afterNodes = [
      node('paragraph', afterSource, 'Moved'),
      node('paragraph', afterSource, 'First'),
      node('paragraph', afterSource, 'Last')
    ]

    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })

    expect(plan.beforeRanges.map((range) =>
      beforeSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['Moved'])
    expect(plan.afterRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['Moved'])
  })

  test('reports source-only changes without inventing rendered ranges', () => {
    const plan = createDocumentVisualDiffPlan({
      beforeSource: '#set text(size: 10pt)\n',
      afterSource: '#set text(size: 11pt)\n',
      beforeNodes: [],
      afterNodes: []
    })

    expect(plan).toEqual({
      beforeRanges: [],
      afterRanges: [],
      changedSourceUnits: 2
    })
  })

  test('keeps a changed line precise inside one coarse structural node', () => {
    const beforePrefix = [
      '#show: theme.with(',
      '  title: [Stable title],',
      '  author: [Previous author],',
      ')'
    ].join('\n')
    const afterPrefix = beforePrefix.replace('Previous author', 'Current author')
    const beforeSource = `${beforePrefix}\n\n= Stable section\n`
    const afterSource = `${afterPrefix}\n\n= Stable section\n`
    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes: [
        node('code', beforeSource, beforePrefix),
        node('heading', beforeSource, '= Stable section')
      ],
      afterNodes: [
        node('code', afterSource, afterPrefix),
        node('heading', afterSource, '= Stable section')
      ]
    })

    expect(plan.beforeRanges.map((range) =>
      beforeSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Previous author],\n'])
    expect(plan.afterRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Current author],\n'])
  })

  test('keeps repeated unchanged lines out of a coarse changed node', () => {
    const beforePrefix = [
      '#show: theme.with(',
      '  [same],',
      '  author: [Previous author],',
      '  [same],',
      ')'
    ].join('\n')
    const afterPrefix = beforePrefix.replace('Previous author', 'Current author')
    const beforeSource = `${beforePrefix}\n`
    const afterSource = `${afterPrefix}\n`
    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes: [node('code', beforeSource, beforePrefix)],
      afterNodes: [node('code', afterSource, afterPrefix)]
    })

    expect(plan.beforeRanges.map((range) =>
      beforeSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Previous author],\n'])
    expect(plan.afterRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Current author],\n'])
  })

  test('keeps distant edits as separate ranges inside one coarse node', () => {
    const beforePrefix = [
      '#show: theme.with(',
      '  title: [Previous title],',
      '  stable: [Keep this line],',
      '  author: [Previous author],',
      ')'
    ].join('\n')
    const afterPrefix = beforePrefix
      .replace('Previous title', 'Current title')
      .replace('Previous author', 'Current author')
    const beforeSource = `${beforePrefix}\n`
    const afterSource = `${afterPrefix}\n`
    const plan = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes: [node('code', beforeSource, beforePrefix)],
      afterNodes: [node('code', afterSource, afterPrefix)]
    })

    expect(plan.beforeRanges.map((range) =>
      beforeSource.slice(range.startOffset, range.endOffset)
    )).toEqual([
      '  title: [Previous title],\n',
      '  author: [Previous author],\n'
    ])
    expect(plan.afterRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual([
      '  title: [Current title],\n',
      '  author: [Current author],\n'
    ])
  })

  test('does not mark the unchanged side of a line-only insertion or deletion', () => {
    const beforePrefix = [
      '#show: theme.with(',
      '  title: [Stable title],',
      ')'
    ].join('\n')
    const afterPrefix = [
      '#show: theme.with(',
      '  title: [Stable title],',
      '  author: [Added author],',
      ')'
    ].join('\n')
    const beforeSource = `${beforePrefix}\n\n= Stable section\n`
    const afterSource = `${afterPrefix}\n\n= Stable section\n`
    const beforeNodes = [
      node('code', beforeSource, beforePrefix),
      node('heading', beforeSource, '= Stable section')
    ]
    const afterNodes = [
      node('code', afterSource, afterPrefix),
      node('heading', afterSource, '= Stable section')
    ]

    const insertion = createDocumentVisualDiffPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })
    expect(insertion.beforeRanges).toEqual([])
    expect(insertion.afterRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Added author],\n'])

    const deletion = createDocumentVisualDiffPlan({
      beforeSource: afterSource,
      afterSource: beforeSource,
      beforeNodes: afterNodes,
      afterNodes: beforeNodes
    })
    expect(deletion.beforeRanges.map((range) =>
      afterSource.slice(range.startOffset, range.endOffset)
    )).toEqual(['  author: [Added author],\n'])
    expect(deletion.afterRanges).toEqual([])
  })

  test('removes changed AST blocks from the bottom before adding replacements', () => {
    const beforeSource = '= Title\n\nFirst paragraph.\n\nSecond paragraph.\n'
    const afterSource = '= Title\n\nFirst paragraph changed.\n\nThird paragraph.\n'
    const beforeNodes = [
      node('heading', beforeSource, '= Title'),
      node('paragraph', beforeSource, 'First paragraph.'),
      node('paragraph', beforeSource, 'Second paragraph.')
    ]
    const afterNodes = [
      node('heading', afterSource, '= Title'),
      node('paragraph', afterSource, 'First paragraph changed.'),
      node('paragraph', afterSource, 'Third paragraph.')
    ]

    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })

    expect(plan.frames.map((frame) => [
      frame.kind,
      frame.focus.preview
    ])).toEqual([
      ['remove', 'Second paragraph.'],
      ['remove', 'First paragraph.'],
      ['add', 'First paragraph changed.'],
      ['add', 'Third paragraph.']
    ])
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
    expect(plan.changedSourceUnits).toBeGreaterThan(0)
    expect(plan.frames.every((frame) =>
      frame.focus.startOffset >= 0 &&
      frame.focus.endOffset >= frame.focus.startOffset &&
      frame.focus.endOffset <= frame.source.length
    )).toBe(true)
  })

  test('preserves repeated unchanged blocks by AST kind and exact source order', () => {
    const beforeSource = 'Same\n\nMiddle\n\nSame\n'
    const afterSource = 'Same\n\nInserted\n\nMiddle\n\nSame\n'
    const beforeNodes = [
      node('paragraph', beforeSource, 'Same', 0),
      node('paragraph', beforeSource, 'Middle'),
      node('paragraph', beforeSource, 'Same', beforeSource.lastIndexOf('Same'))
    ]
    const afterNodes = [
      node('paragraph', afterSource, 'Same', 0),
      node('paragraph', afterSource, 'Inserted'),
      node('paragraph', afterSource, 'Middle'),
      node('paragraph', afterSource, 'Same', afterSource.lastIndexOf('Same'))
    ]

    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes,
      afterNodes
    })

    expect(plan.frames).toHaveLength(1)
    expect(plan.frames[0]).toMatchObject({
      kind: 'add',
      source: afterSource,
      focus: { preview: 'Inserted' }
    })
  })

  test('uses UTF-16 provider offsets without splitting non-BMP text', () => {
    const beforeSource = '😀 旧内容\n\n尾部\n'
    const afterSource = '😀 新内容\n\n尾部\n'
    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: [
        node('paragraph', beforeSource, '😀 旧内容'),
        node('paragraph', beforeSource, '尾部')
      ],
      afterNodes: [
        node('paragraph', afterSource, '😀 新内容'),
        node('paragraph', afterSource, '尾部')
      ]
    })

    expect(plan.frames[0]?.source).toBe('\n\n尾部\n')
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
    expect(plan.frames.at(-1)?.focus.endOffset).toBe('😀 新内容'.length)
  })

  test('caps compilation frames while retaining exact final source', () => {
    const beforeParts = Array.from({ length: 12 }, (_, index) => `Old ${index}`)
    const afterParts = Array.from({ length: 12 }, (_, index) => `New ${index}`)
    const beforeSource = `${beforeParts.join('\n\n')}\n`
    const afterSource = `${afterParts.join('\n\n')}\n`

    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: beforeParts.map((part) => node('paragraph', beforeSource, part)),
      afterNodes: afterParts.map((part) => node('paragraph', afterSource, part)),
      maxFrames: 6
    })

    expect(plan.frames).toHaveLength(6)
    expect(plan.frames.slice(0, 3).every((frame) => frame.kind === 'remove')).toBe(true)
    expect(plan.frames.slice(3).every((frame) => frame.kind === 'add')).toBe(true)
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
  })

  test('falls back to one exact frame when the provider has no structural blocks', () => {
    const plan = createExternalEditTransitionPlan({
      beforeSource: '',
      afterSource: '\n',
      beforeNodes: [],
      afterNodes: []
    })

    expect(plan.frames).toEqual([{
      kind: 'add',
      source: '\n',
      focus: {
        kind: 'code',
        preview: '',
        startOffset: 0,
        endOffset: 0
      }
    }])
    expect(plan.changedSourceUnits).toBe(1)
  })

  test('honors a one-frame cap and keeps removal-only output exact', () => {
    const beforeSource = 'Keep\n\nRemove\n'
    const afterSource = 'Keep\n'
    const removalPlan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: [
        node('paragraph', beforeSource, 'Keep'),
        node('paragraph', beforeSource, 'Remove')
      ],
      afterNodes: [node('paragraph', afterSource, 'Keep')],
      maxFrames: 1
    })
    const replacementPlan = createExternalEditTransitionPlan({
      beforeSource: 'Old\n',
      afterSource: 'New\n',
      beforeNodes: [node('paragraph', 'Old\n', 'Old')],
      afterNodes: [node('paragraph', 'New\n', 'New')],
      maxFrames: 1
    })

    expect(removalPlan.frames).toHaveLength(1)
    expect(removalPlan.frames[0]?.source).toBe(afterSource)
    expect(replacementPlan.frames).toHaveLength(1)
    expect(replacementPlan.frames[0]).toMatchObject({
      kind: 'add',
      source: 'New\n'
    })
  })

  test('reveals short text nodes one grapheme at a time in typing mode', () => {
    const beforeSource = 'Keep\n'
    const afterSource = 'Keep\n\n好😀\n'
    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: [node('paragraph', beforeSource, 'Keep')],
      afterNodes: [
        node('paragraph', afterSource, 'Keep'),
        node('paragraph', afterSource, '好😀')
      ],
      additionStyle: 'typing',
      maxFrames: 8
    })

    expect(plan.frames.map((frame) => frame.source)).toEqual([
      'Keep\n\n好\n',
      afterSource
    ])
    expect(plan.frames.every((frame) => frame.typing)).toBe(true)
    expect(plan.frames[0]?.focus).toMatchObject({
      startOffset: 'Keep\n\n'.length,
      endOffset: 'Keep\n\n好'.length
    })
  })

  test('keeps structural code additions whole in typing mode', () => {
    const beforeSource = '= Title\n'
    const afterSource = '= Title\n\n#theorem[Long content]\n'
    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: [node('heading', beforeSource, '= Title')],
      afterNodes: [
        node('heading', afterSource, '= Title'),
        node('code', afterSource, '#theorem[Long content]')
      ],
      additionStyle: 'typing',
      maxFrames: 20
    })

    expect(plan.frames).toEqual([
      expect.objectContaining({
        kind: 'add',
        source: afterSource,
        typing: false
      })
    ])
  })

  test('caps typing snapshots by source-memory budget and keeps the final source exact', () => {
    const insertedText = 'abcdefghijklmnopqrstuvwxyz'
    const beforeSource = `${'x'.repeat(200_000)}\n`
    const afterSource = `${beforeSource}\n${insertedText}\n`
    const plan = createExternalEditTransitionPlan({
      beforeSource,
      afterSource,
      beforeNodes: [node('paragraph', beforeSource, 'x'.repeat(200_000))],
      afterNodes: [
        node('paragraph', afterSource, 'x'.repeat(200_000)),
        node('paragraph', afterSource, insertedText)
      ],
      additionStyle: 'typing',
      maxFrames: 48
    })

    expect(plan.frames.length).toBeLessThanOrEqual(10)
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
  })
})

function node(
  kind: DocumentNodeKind,
  source: string,
  text: string,
  startOffset = source.indexOf(text)
): DocumentNode {
  const endOffset = startOffset + text.length
  return {
    id: `${kind}:${startOffset}`,
    sourceRevision: 0,
    moveScope: 'root',
    kind,
    preview: text,
    range: {
      filePath,
      start: position(source, startOffset),
      end: position(source, endOffset)
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}

function position(source: string, offset: number) {
  const prefix = source.slice(0, offset)
  const lines = prefix.split('\n')
  return {
    path: filePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
