import { describe, expect, test } from 'vitest'

import {
  clampTerminalPanelHeight,
  clampTerminalPanelWidth,
  createDefaultTerminalPanelWidth,
  revealTerminalTabScrollLeft,
  selectAdjacentTerminalId,
  selectTerminalAfterClose,
  type WorkspaceTerminalSessionView
} from '../../../../../packages/editor/src/workspace-terminal/model'

describe('workspace terminal panel model', () => {
  const sessions = ['one', 'two', 'three'].map((id) => ({
    id,
    title: id,
    cwd: '/tmp',
    shell: '/bin/zsh',
    status: 'running' as const,
    exitCode: null
  })) satisfies WorkspaceTerminalSessionView[]

  test('cycles sessions in both directions', () => {
    expect(selectAdjacentTerminalId(sessions, 'three', 1)).toBe('one')
    expect(selectAdjacentTerminalId(sessions, 'one', -1)).toBe('three')
  })

  test('selects the nearest surviving terminal after closing the active one', () => {
    expect(selectTerminalAfterClose(sessions, 'two', 'two')).toBe('three')
    expect(selectTerminalAfterClose(sessions, 'three', 'three')).toBe('two')
    expect(selectTerminalAfterClose(sessions, 'one', 'three')).toBe('three')
  })

  test('keeps a resized panel usable without covering the entire editor', () => {
    expect(clampTerminalPanelHeight(40, 800)).toBe(160)
    expect(clampTerminalPanelHeight(900, 800)).toBe(704)
    expect(clampTerminalPanelHeight(200, 220)).toBe(140)
    expect(clampTerminalPanelWidth(40, 1_200)).toBe(320)
    expect(clampTerminalPanelWidth(2_000, 1_200)).toBe(880)
    expect(clampTerminalPanelWidth(200, 420)).toBe(220)
    expect(createDefaultTerminalPanelWidth(900)).toBe(320)
    expect(createDefaultTerminalPanelWidth(1_280)).toBe(384)
    expect(createDefaultTerminalPanelWidth(1_920)).toBe(420)
    expect(revealTerminalTabScrollLeft({
      currentScrollLeft: 0,
      viewportWidth: 274,
      itemStart: 321,
      itemWidth: 104
    })).toBe(151)
    expect(revealTerminalTabScrollLeft({
      currentScrollLeft: 151,
      viewportWidth: 274,
      itemStart: 5,
      itemWidth: 104
    })).toBe(5)
    expect(revealTerminalTabScrollLeft({
      currentScrollLeft: 0,
      viewportWidth: 274,
      itemStart: 100,
      itemWidth: 104
    })).toBe(0)
  })
})
