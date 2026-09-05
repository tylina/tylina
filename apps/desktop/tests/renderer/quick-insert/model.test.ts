import { describe, expect, test } from 'vitest'

import {
  createQuickInsertGroups,
  createQuickInsertItems,
  filterQuickInsertItems
} from '../../../../../packages/editor/src/quick-insert/model'

describe('quick insert model', () => {
  test('exposes source commands and the existing visual tools without duplicate edit logic', () => {
    const items = createQuickInsertItems('en')

    expect(items.find((item) => item.id === 'heading-1')?.action).toEqual({
      kind: 'markup',
      command: 'heading-1'
    })
    expect(items.find((item) => item.id === 'page-break')?.action).toEqual({
      kind: 'markup',
      command: 'page-break'
    })
    expect(items.find((item) => item.id === 'visual-table')?.action).toEqual({
      kind: 'tool',
      tool: 'table'
    })
    expect(items.find((item) => item.id === 'theorem')?.action).toEqual({
      kind: 'tool',
      tool: 'theorem'
    })
    expect(items.find((item) => item.id === 'package-prefix')?.action).toEqual({
      kind: 'tool',
      tool: 'package-prefix'
    })
    expect(items.find((item) => item.id === 'font-settings')?.action).toEqual({
      kind: 'tool',
      tool: 'font-browser'
    })
    expect(items.find((item) => item.id === 'symbols')?.action).toEqual({ kind: 'symbols' })
  })

  test('searches localized labels and aliases using all entered terms', () => {
    const items = createQuickInsertItems('en')

    expect(filterQuickInsertItems(items, '三线 表格').map((item) => item.id))
      .toEqual(['visual-table'])
    expect(filterQuickInsertItems(items, 'visual formula').map((item) => item.id))
      .toContain('visual-formula')
    expect(filterQuickInsertItems(items, 'no-such-item')).toEqual([])
  })

  test('keeps the compact category hierarchy when opened from a blank line', () => {
    const items = createQuickInsertItems('en')
    const groups = createQuickInsertGroups({
      items,
      query: '',
      invocation: 'blank-line'
    })

    expect(groups.map((group) => group.category)).toEqual(['structure', 'text', 'visual'])
    expect(groups[0].items.map((item) => item.id)).toEqual([
      'heading-1',
      'heading-2',
      'heading-3',
      'heading-4',
      'heading-5',
      'heading-6',
      'bullet-list',
      'numbered-list',
      'term-list',
      'quote',
      'footnote',
      'paragraph-break',
      'line-break',
      'page-break',
      'inline-math',
      'block-math',
      'outline'
    ])
    expect(groups[2].items.map((item) => item.id)).toContain('theorem')
    expect(groups.flatMap((group) => group.items)).toHaveLength(items.length)
  })

  test('places one Agent directory at the end of blank-line insertion', () => {
    const items = createQuickInsertItems('en', {
      includeAgentSkills: true
    })
    const blankLineGroups = createQuickInsertGroups({
      items,
      query: '',
      invocation: 'blank-line'
    })

    expect(blankLineGroups.map((group) => group.category)).toEqual([
      'structure',
      'text',
      'visual',
      'ai'
    ])
    expect(
      blankLineGroups.find((group) => group.category === 'ai')?.items
        .map((item) => item.id)
    ).toEqual([
      'agent-menu'
    ])
    expect(createQuickInsertGroups({
      items,
      query: '',
      invocation: 'general'
    }).some((group) => group.category === 'ai')).toBe(false)
  })

  test('starts the Agent directory with a generic conversation before Skills', () => {
    const groups = createQuickInsertGroups({
      items: createQuickInsertItems('en', {
        includeAgentSkills: true
      }),
      query: '',
      invocation: 'agent'
    })

    expect(groups.map((group) => group.category)).toEqual(['ai'])
    expect(groups[0].items.slice(0, 5).map((item) => item.id)).toEqual([
      'agent-prompt',
      'agent-skill-continue-writing',
      'agent-skill-organize-notes',
      'agent-skill-write-report',
      'agent-skill-quick-slides'
    ])
  })

  test('searches every insertion Skill inside the Agent directory', () => {
    const groups = createQuickInsertGroups({
      items: createQuickInsertItems('en', {
        includeAgentSkills: true
      }),
      query: 'math proof',
      invocation: 'agent'
    })

    expect(groups.map((group) => group.category)).toEqual(['ai'])
    expect(groups[0].items.map((item) => item.id)).toEqual([
      'agent-skill-write-math-proof',
      'agent-skill-review-math-proof'
    ])
  })

  test('places theorem with visual tools and localizes the package preamble', () => {
    const items = createQuickInsertItems('zh-CN')

    expect(items.find((item) => item.id === 'theorem')).toMatchObject({
      label: '定理环境…',
      category: 'visual'
    })
    expect(items.find((item) => item.id === 'package-prefix')?.label)
      .toBe('包前置配置…')
  })

  test('orders visual actions by task and gives ambiguous actions distinct icons', () => {
    const visualItems = createQuickInsertItems('en')
      .filter((item) => item.category === 'visual')

    expect(visualItems.map((item) => item.id)).toEqual([
      'document-reuse',
      'visual-formula',
      'symbols',
      'visual-table',
      'theorem',
      'mermaid',
      'quiver',
      'font-settings',
      'document-setup',
      'package-prefix'
    ])
    expect(Object.fromEntries(visualItems.map((item) => [item.id, item.icon]))).toEqual({
      'document-reuse': 'reuse',
      'visual-formula': 'formula',
      symbols: 'symbols',
      'visual-table': 'table',
      theorem: 'theorem',
      mermaid: 'mermaid',
      quiver: 'quiver',
      'font-settings': 'font',
      'document-setup': 'document-settings',
      'package-prefix': 'package'
    })

    const textItems = createQuickInsertItems('en')
      .filter((item) => item.category === 'text')
    expect(Object.fromEntries(textItems.map((item) => [item.id, item.icon]))).toMatchObject({
      strong: 'bold',
      emphasis: 'italic',
      link: 'link',
      label: 'label',
      reference: 'reference'
    })
  })

  test('searches every action from a blank line instead of hiding less common choices', () => {
    const groups = createQuickInsertGroups({
      items: createQuickInsertItems('en'),
      query: 'link',
      invocation: 'blank-line'
    })

    expect(groups.map((group) => group.category)).toEqual(['text'])
    expect(groups.flatMap((group) => group.items).map((item) => item.id)).toEqual(['link'])
  })

  test('keeps the current-document browser as one dedicated visual action', () => {
    const items = createQuickInsertItems('zh-CN')
    expect(items.filter((item) => item.action.kind === 'open-reuse')).toEqual([
      expect.objectContaining({
        id: 'document-reuse',
        label: '复用本文内容…',
        category: 'visual'
      })
    ])
    expect(createQuickInsertGroups({
      items,
      query: '',
      invocation: 'reuse'
    })).toEqual([])
  })
})
