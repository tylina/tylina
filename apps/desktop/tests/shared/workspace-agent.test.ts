import { describe, expect, test } from 'vitest'

import {
  normalizeWorkspaceAgentId,
  normalizeWorkspaceAgentPath,
  normalizeWorkspaceAgentPrompt,
  normalizeWorkspaceAgentSelectionContext
} from '../../src/shared/workspace-agent'

describe('workspace agent IPC values', () => {
  test('requires bounded non-empty session ids and workspace paths', () => {
    expect(normalizeWorkspaceAgentId('session-1')).toBe('session-1')
    expect(normalizeWorkspaceAgentId('')).toBeNull()
    expect(normalizeWorkspaceAgentId('x'.repeat(257))).toBeNull()

    expect(normalizeWorkspaceAgentPath('/workspace')).toBe('/workspace')
    expect(normalizeWorkspaceAgentPath('')).toBeNull()
    expect(normalizeWorkspaceAgentPath('x'.repeat(8193))).toBeNull()
  })

  test('trims prompts without accepting empty or unbounded input', () => {
    expect(normalizeWorkspaceAgentPrompt('  improve the introduction  ')).toBe(
      'improve the introduction'
    )
    expect(normalizeWorkspaceAgentPrompt(' \n ')).toBeNull()
    expect(normalizeWorkspaceAgentPrompt('x'.repeat(64 * 1024 + 1))).toBeNull()
  })

  test('accepts only bounded source-backed selection context', () => {
    expect(normalizeWorkspaceAgentSelectionContext({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 4,
      endLine: 6,
      source: '= Selected\nText'
    })).toEqual({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 4,
      endLine: 6,
      source: '= Selected\nText'
    })
    expect(normalizeWorkspaceAgentSelectionContext({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 6,
      endLine: 4,
      source: 'invalid'
    })).toBeNull()
    expect(normalizeWorkspaceAgentSelectionContext({
      kind: 'selection',
      filePath: '../outside.typ',
      startLine: 1,
      endLine: 1,
      source: 'invalid'
    })).toBeNull()
    expect(normalizeWorkspaceAgentSelectionContext({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 1,
      endLine: 1,
      source: 'x'.repeat(128 * 1024 + 1)
    })).toBeNull()
  })
})
