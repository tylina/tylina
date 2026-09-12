import { describe, expect, test } from 'vitest'

import { createWorkspaceHistoryFileChanges } from '@tylina/editor-host/workspace-history'

describe('workspace history change summaries', () => {
  test('summarizes exact changed line spans without counting trailing newlines', () => {
    expect(createWorkspaceHistoryFileChanges(
      {
        '/workspace/main.typ': '= Title\nOld line\nTail\n',
        '/workspace/removed.typ': 'One\nTwo\n'
      },
      {
        '/workspace/added.typ': 'New\n',
        '/workspace/main.typ': '= Title\nNew line\nExtra\nTail\n'
      }
    )).toEqual([
      {
        path: '/workspace/added.typ',
        kind: 'added',
        addedLines: 1,
        removedLines: 0
      },
      {
        path: '/workspace/main.typ',
        kind: 'modified',
        addedLines: 2,
        removedLines: 1
      },
      {
        path: '/workspace/removed.typ',
        kind: 'deleted',
        addedLines: 0,
        removedLines: 2
      }
    ])
  })

  test('does not create a change for identical files', () => {
    expect(createWorkspaceHistoryFileChanges(
      { '/workspace/main.typ': '= Same\n' },
      { '/workspace/main.typ': '= Same\n' }
    )).toEqual([])
  })
})
