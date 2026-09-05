import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentPromptHistory,
  recordWorkspaceAgentPrompt,
  redoWorkspaceAgentPrompt,
  undoWorkspaceAgentPrompt
} from '../../../../../packages/editor/src/workspace-agent/composer-history'

describe('workspace Agent composer history', () => {
  test('coalesces one typing burst and preserves redo', () => {
    let history = createWorkspaceAgentPromptHistory('')
    history = recordWorkspaceAgentPrompt(
      history,
      snapshot('h'),
      { inputType: 'insertText', at: 100 }
    )
    history = recordWorkspaceAgentPrompt(
      history,
      snapshot('hi'),
      { inputType: 'insertText', at: 200 }
    )

    history = undoWorkspaceAgentPrompt(history)
    expect(history.present.value).toBe('')
    history = redoWorkspaceAgentPrompt(history)
    expect(history.present.value).toBe('hi')
  })

  test('starts a new undo step after a pause or input-kind change', () => {
    let history = createWorkspaceAgentPromptHistory('')
    history = recordWorkspaceAgentPrompt(
      history,
      snapshot('hello'),
      { inputType: 'insertText', at: 100 }
    )
    history = recordWorkspaceAgentPrompt(
      history,
      snapshot('hello!'),
      { inputType: 'insertText', at: 1_000 }
    )
    history = recordWorkspaceAgentPrompt(
      history,
      snapshot('hello'),
      { inputType: 'deleteContentBackward', at: 1_100 }
    )

    history = undoWorkspaceAgentPrompt(history)
    expect(history.present.value).toBe('hello!')
    history = undoWorkspaceAgentPrompt(history)
    expect(history.present.value).toBe('hello')
    history = undoWorkspaceAgentPrompt(history)
    expect(history.present.value).toBe('')
  })

  test('keeps programmatic prompt replacements as explicit history steps', () => {
    let history = createWorkspaceAgentPromptHistory('draft')
    history = recordWorkspaceAgentPrompt(history, snapshot('Skill prompt'))
    history = undoWorkspaceAgentPrompt(history)

    expect(history.present).toEqual({
      value: 'draft',
      selectionStart: 5,
      selectionEnd: 5
    })
  })
})

function snapshot(value: string) {
  return {
    value,
    selectionStart: value.length,
    selectionEnd: value.length
  }
}
