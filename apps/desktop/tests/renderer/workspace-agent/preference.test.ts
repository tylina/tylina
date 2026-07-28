// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest'

import {
  PREFERRED_WORKSPACE_AGENT_STORAGE_KEY,
  persistPreferredWorkspaceAgentId,
  readPreferredWorkspaceAgentId,
  resolveWorkspaceAgentDefaultId
} from '../../../src/renderer/src/workspace-agent/preference'
import type {
  WorkspaceAgentCatalog
} from '../../../src/shared/workspace-agent'

const catalog: WorkspaceAgentCatalog = {
  defaultAgentId: 'bundled-codex',
  agents: [{
    id: 'bundled-codex',
    name: 'Codex',
    description: null,
    source: 'bundled',
    launchHint: null
  }, {
    id: 'gemini',
    name: 'Gemini CLI',
    description: null,
    source: 'detected',
    launchHint: 'gemini --acp'
  }]
}

describe('workspace Agent preference', () => {
  beforeEach(() => window.localStorage.clear())

  test('resolves an available preference and otherwise falls back safely', () => {
    expect(resolveWorkspaceAgentDefaultId(catalog, 'gemini')).toBe('gemini')
    expect(resolveWorkspaceAgentDefaultId(catalog, 'missing')).toBe(
      'bundled-codex'
    )
    expect(resolveWorkspaceAgentDefaultId({
      defaultAgentId: 'missing',
      agents: [catalog.agents[1]!]
    }, null)).toBe('gemini')
    expect(resolveWorkspaceAgentDefaultId(null, 'gemini')).toBeNull()
  })

  test('persists only normalized Agent identifiers', () => {
    persistPreferredWorkspaceAgentId('gemini')
    expect(readPreferredWorkspaceAgentId()).toBe('gemini')
    expect(window.localStorage.getItem(
      PREFERRED_WORKSPACE_AGENT_STORAGE_KEY
    )).toBe('gemini')

    persistPreferredWorkspaceAgentId('')
    expect(readPreferredWorkspaceAgentId()).toBeNull()
    expect(window.localStorage.getItem(
      PREFERRED_WORKSPACE_AGENT_STORAGE_KEY
    )).toBeNull()
  })
})
