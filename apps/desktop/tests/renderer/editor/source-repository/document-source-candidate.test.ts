import { describe, expect, test, vi } from 'vitest'

import { createInitialEditorState } from '../../../../../../packages/editor/src/editor/state'
import {
  validateDocumentSourceCommandCandidate
} from '../../../../../../packages/editor/src/editor/source-repository/document-source-candidate'

describe('Document source candidate validation', () => {
  test('returns the exact candidate only after whole-workspace validation', async () => {
    const state = createInitialEditorState('= Heading')
    const filePath = state.workspace.mainFilePath
    const validateWorkspace = vi.fn(async () => ({ valid: true }))
    const candidate = await validateDocumentSourceCommandCandidate({
      provider: { validateWorkspace },
      workspace: state.workspace,
      filePath,
      expectedSource: '= Heading',
      plan: {
        edits: [{ startOffset: 0, endOffset: 9, replacement: 'Heading' }],
        selectionStartOffset: 0,
        selectionEndOffset: 7
      }
    })

    expect(candidate?.source).toBe('Heading')
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [filePath]: expect.objectContaining({ contents: 'Heading' })
        })
      })
    })
  })

  test('rejects an invalid candidate and malformed fractional ranges', async () => {
    const state = createInitialEditorState('Text')
    const filePath = state.workspace.mainFilePath
    const validateWorkspace = vi.fn(async () => ({ valid: false }))
    await expect(validateDocumentSourceCommandCandidate({
      provider: { validateWorkspace },
      workspace: state.workspace,
      filePath,
      expectedSource: 'Text',
      plan: {
        edits: [{ startOffset: 0, endOffset: 4, replacement: '*Text*' }],
        selectionStartOffset: 1,
        selectionEndOffset: 5
      }
    })).resolves.toBeNull()
    await expect(validateDocumentSourceCommandCandidate({
      provider: { validateWorkspace },
      workspace: state.workspace,
      filePath,
      expectedSource: 'Text',
      plan: {
        edits: [{ startOffset: 0.5, endOffset: 4, replacement: '' }],
        selectionStartOffset: 0,
        selectionEndOffset: 0
      }
    })).resolves.toBeNull()
    expect(validateWorkspace).toHaveBeenCalledOnce()
  })
})
