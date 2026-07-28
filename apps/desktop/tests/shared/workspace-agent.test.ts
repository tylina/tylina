import { describe, expect, test } from 'vitest'

import {
  normalizeWorkspaceAgentId,
  normalizeWorkspaceAgentPath,
  normalizeWorkspaceAgentPrompt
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
})
