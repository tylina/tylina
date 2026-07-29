// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest'

import {
  persistWorkspaceAgentConfigPreference,
  PREFERRED_WORKSPACE_AGENT_STORAGE_KEY,
  readWorkspaceAgentConfigPreferences,
  resolveWorkspaceAgentConfigPreferences,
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

  test('persists supported configuration values per Agent', () => {
    persistWorkspaceAgentConfigPreference(
      'bundled-codex',
      'model',
      'gpt-5.6-sol'
    )
    persistWorkspaceAgentConfigPreference(
      'bundled-codex',
      'effort',
      'max'
    )
    persistWorkspaceAgentConfigPreference('gemini', 'approval', true)

    expect(readWorkspaceAgentConfigPreferences('bundled-codex')).toEqual({
      effort: 'max',
      model: 'gpt-5.6-sol'
    })
    expect(readWorkspaceAgentConfigPreferences('gemini')).toEqual({
      approval: true
    })
  })

  test('restores only values supported by the current ACP session', () => {
    const preferences = {
      model: 'deep',
      effort: 'missing',
      approval: true
    }

    expect(resolveWorkspaceAgentConfigPreferences([{
      id: 'model',
      name: 'Model',
      description: null,
      category: 'model',
      type: 'select',
      currentValue: 'balanced',
      options: [{
        type: 'option',
        value: 'balanced',
        name: 'Balanced',
        description: null
      }, {
        type: 'group',
        id: 'advanced',
        name: 'Advanced',
        options: [{
          value: 'deep',
          name: 'Deep',
          description: null
        }]
      }]
    }, {
      id: 'effort',
      name: 'Effort',
      description: null,
      category: 'effort',
      type: 'select',
      currentValue: 'medium',
      options: [{
        type: 'option',
        value: 'medium',
        name: 'Medium',
        description: null
      }]
    }, {
      id: 'approval',
      name: 'Approval',
      description: null,
      category: null,
      type: 'boolean',
      currentValue: false
    }], preferences)).toEqual([
      { configId: 'model', value: 'deep' },
      { configId: 'approval', value: true }
    ])
  })
})
