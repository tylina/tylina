import { describe, expect, test } from 'vitest'

import {
  normalizeWorkspaceAgentId,
  normalizeWorkspaceAgentPath,
  normalizeWorkspaceAgentPrompt,
  normalizeWorkspaceAgentPromptAttachments,
  normalizeWorkspaceAgentSelectionAttachment,
  normalizeWorkspaceAgentConfiguredAgentInput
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

  test('accepts only bounded source-backed selection attachments', () => {
    expect(normalizeWorkspaceAgentSelectionAttachment({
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
    expect(normalizeWorkspaceAgentSelectionAttachment({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 6,
      endLine: 4,
      source: 'invalid'
    })).toBeNull()
    expect(normalizeWorkspaceAgentSelectionAttachment({
      kind: 'selection',
      filePath: '../outside.typ',
      startLine: 1,
      endLine: 1,
      source: 'invalid'
    })).toBeNull()
    expect(normalizeWorkspaceAgentSelectionAttachment({
      kind: 'selection',
      filePath: 'main.typ',
      startLine: 1,
      endLine: 1,
      source: 'x'.repeat(128 * 1024 + 1)
    })).toBeNull()
  })

  test('normalizes bounded selection and workspace entry attachments as one list', () => {
    expect(normalizeWorkspaceAgentPromptAttachments([
      {
        kind: 'workspace-entry',
        path: 'chapters/one.typ',
        entryKind: 'file'
      },
      {
        kind: 'workspace-entry',
        path: 'assets',
        entryKind: 'folder'
      },
      {
        kind: 'selection',
        filePath: 'main.typ',
        startLine: 1,
        endLine: 1,
        source: '= Selected'
      }
    ])).toEqual([
      {
        kind: 'workspace-entry',
        path: 'chapters/one.typ',
        entryKind: 'file'
      },
      {
        kind: 'workspace-entry',
        path: 'assets',
        entryKind: 'folder'
      },
      {
        kind: 'selection',
        filePath: 'main.typ',
        startLine: 1,
        endLine: 1,
        source: '= Selected'
      }
    ])

    expect(normalizeWorkspaceAgentPromptAttachments([
      {
        kind: 'workspace-entry',
        path: '../outside.typ',
        entryKind: 'file'
      }
    ])).toBeNull()
    expect(normalizeWorkspaceAgentPromptAttachments(new Array(25).fill({
      kind: 'workspace-entry',
      path: 'main.typ',
      entryKind: 'file'
    }))).toBeNull()
  })

  test('keeps configured ACP commands as direct executable plus argument vector', () => {
    expect(normalizeWorkspaceAgentConfiguredAgentInput({
      id: null,
      name: '  Local Agent  ',
      command: '  agent-acp  ',
      args: ['--stdio', 'profile with spaces']
    })).toEqual({
      id: null,
      name: 'Local Agent',
      command: 'agent-acp',
      args: ['--stdio', 'profile with spaces']
    })
    expect(normalizeWorkspaceAgentConfiguredAgentInput({
      id: null,
      name: 'Agent',
      command: 'agent-acp\u0000--stdio',
      args: []
    })).toBeNull()
    expect(normalizeWorkspaceAgentConfiguredAgentInput({
      id: null,
      name: 'Agent',
      command: 'agent-acp',
      args: new Array(65).fill('--flag')
    })).toBeNull()
  })
})
