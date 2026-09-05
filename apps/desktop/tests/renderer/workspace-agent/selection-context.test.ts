import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentSelectionContext
} from '../../../../../packages/editor/src/workspace-agent/selection-context'

describe('workspace Agent selection context', () => {
  test('captures exact selected source with a workspace-relative file and line range', () => {
    const source = '= Heading\nFirst line\nSecond line\n'
    const startOffset = source.indexOf('First')
    const endOffset = source.indexOf('\n', source.indexOf('Second'))

    expect(createWorkspaceAgentSelectionContext({
      workspaceRootPath: '/workspace',
      filePath: '/workspace/chapters/main.typ',
      source,
      startOffset,
      endOffset
    })).toEqual({
      kind: 'selection',
      filePath: 'chapters/main.typ',
      startLine: 2,
      endLine: 3,
      source: 'First line\nSecond line'
    })
  })

  test('does not attach collapsed, stale, or unbounded selections', () => {
    const base = {
      workspaceRootPath: '/workspace',
      filePath: '/workspace/main.typ',
      source: 'Text',
      startOffset: 0
    }
    expect(createWorkspaceAgentSelectionContext({
      ...base,
      endOffset: 0
    })).toBeNull()
    expect(createWorkspaceAgentSelectionContext({
      ...base,
      endOffset: 5
    })).toBeNull()
    expect(createWorkspaceAgentSelectionContext({
      ...base,
      source: 'x'.repeat(128 * 1024 + 1),
      endOffset: 128 * 1024 + 1
    })).toBeNull()
  })
})
