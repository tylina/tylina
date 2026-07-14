import { describe, expect, test } from 'vitest'

import {
  clampTerminalPanelHeight,
  selectAdjacentTerminalId,
  selectTerminalAfterClose,
  type WorkspaceTerminalSessionView
} from '../../../src/renderer/src/workspace-terminal/model'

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
  })
})
