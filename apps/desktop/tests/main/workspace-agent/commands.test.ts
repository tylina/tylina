import { describe, expect, test } from 'vitest'

import {
  projectWorkspaceAgentCommands
} from '../../../src/main/workspace-agent/commands'

describe('workspace agent command projection', () => {
  test('bounds, normalizes, and deduplicates Agent-provided commands', () => {
    const commands = projectWorkspaceAgentCommands([
      {
        name: 'review',
        description: '  Review   the current changes. ',
        input: { hint: ' optional   instructions ' }
      },
      {
        name: 'review',
        description: 'Duplicate',
        input: null
      },
      {
        name: 'bad command',
        description: 'Whitespace is not a command name.',
        input: null
      },
      {
        name: '/status',
        description: 'Names arrive without a slash.',
        input: null
      },
      {
        name: '$touying',
        description: 'Create a presentation.',
        input: null,
        _meta: { ignored: 'does not cross the boundary' }
      }
    ])

    expect(commands).toEqual([{
      name: 'review',
      description: 'Review the current changes.',
      inputHint: 'optional instructions'
    }, {
      name: '$touying',
      description: 'Create a presentation.',
      inputHint: null
    }])
    expect(commands[1]).not.toHaveProperty('_meta')
  })

  test('caps the complete session command snapshot', () => {
    const commands = projectWorkspaceAgentCommands(
      Array.from({ length: 240 }, (_value, index) => ({
        name: `command-${index}`,
        description: `Command ${index}`,
        input: null
      }))
    )

    expect(commands).toHaveLength(200)
    expect(commands.at(-1)?.name).toBe('command-199')
  })
})
