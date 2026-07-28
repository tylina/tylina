import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { describe, expect, test } from 'vitest'

import {
  isWorkspaceAgentConfigValueAvailable,
  projectWorkspaceAgentConfigOptions
} from '../../../src/main/workspace-agent/config-options'

describe('workspace agent config option projection', () => {
  test('preserves agent ordering, groups, categories, and boolean values', () => {
    const options: SessionConfigOption[] = [{
      id: 'model',
      name: 'Model',
      category: 'model',
      description: 'Model used for this session',
      type: 'select',
      currentValue: 'fast',
      options: [{
        group: 'recommended',
        name: 'Recommended',
        options: [{
          value: 'fast',
          name: 'Fast',
          description: 'Low latency'
        }, {
          value: 'deep',
          name: 'Deep',
          description: 'More reasoning'
        }]
      }]
    }, {
      id: 'fast-mode',
      name: 'Fast mode',
      category: 'model_config',
      type: 'boolean',
      currentValue: true
    }]

    const projected = projectWorkspaceAgentConfigOptions(options)

    expect(projected).toEqual([{
      id: 'model',
      name: 'Model',
      category: 'model',
      description: 'Model used for this session',
      type: 'select',
      currentValue: 'fast',
      options: [{
        type: 'group',
        id: 'recommended',
        name: 'Recommended',
        options: [{
          value: 'fast',
          name: 'Fast',
          description: 'Low latency'
        }, {
          value: 'deep',
          name: 'Deep',
          description: 'More reasoning'
        }]
      }]
    }, {
      id: 'fast-mode',
      name: 'Fast mode',
      category: 'model_config',
      description: null,
      type: 'boolean',
      currentValue: true
    }])
    expect(isWorkspaceAgentConfigValueAvailable(projected[0]!, 'deep')).toBe(true)
    expect(isWorkspaceAgentConfigValueAvailable(projected[0]!, 'missing')).toBe(false)
    expect(isWorkspaceAgentConfigValueAvailable(projected[1]!, false)).toBe(true)
  })

  test('drops malformed and duplicate identifiers at the main boundary', () => {
    const projected = projectWorkspaceAgentConfigOptions([{
      id: '',
      name: 'Invalid',
      type: 'boolean',
      currentValue: false
    }, {
      id: 'mode',
      name: 'Mode',
      type: 'select',
      currentValue: 'agent',
      options: [{
        value: 'agent',
        name: 'Agent'
      }, {
        value: 'agent',
        name: 'Duplicate'
      }]
    }, {
      id: 'mode',
      name: 'Duplicate option',
      type: 'boolean',
      currentValue: true
    }])

    expect(projected).toEqual([expect.objectContaining({
      id: 'mode',
      type: 'select',
      options: [{
        type: 'option',
        value: 'agent',
        name: 'Agent',
        description: null
      }]
    })])
  })
})
