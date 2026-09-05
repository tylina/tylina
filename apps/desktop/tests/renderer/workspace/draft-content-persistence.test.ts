import { describe, expect, test } from 'vitest'

import {
  createDraftContentPersistenceGate
} from '../../../../../packages/editor/src/workspace/draft-content-persistence'
import type {
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'

const rootPath = '/drafts/review'
const mainFilePath = `${rootPath}/main.typ`

describe('Draft content persistence gate', () => {
  test('blocks autosave while the physical main file is missing', () => {
    const gate = createDraftContentPersistenceGate()
    const current = createRecord('Still editable')
    const disk = createRecord('Last disk baseline')

    gate.observeMainFileMissing(rootPath)
    expect(gate.canPersist({ rootPath, current, disk })).toBe(false)

    gate.observeMainFileRestored(rootPath)
    expect(gate.canPersist({ rootPath, current, disk })).toBe(true)
  })

  test('stays blocked across duplicate watcher refreshes until current matches disk', () => {
    const gate = createDraftContentPersistenceGate()
    const disk = createRecord('Codex edit')
    const local = createRecord('Local edit')

    gate.observeDiskRefresh({
      rootPath,
      conflicts: [mainFilePath],
      current: local,
      disk
    })
    expect(gate.canPersist({ rootPath, current: local, disk })).toBe(false)

    gate.observeDiskRefresh({
      rootPath,
      conflicts: [],
      current: local,
      disk
    })
    expect(gate.canPersist({ rootPath, current: local, disk })).toBe(false)

    expect(gate.canPersist({ rootPath, current: disk, disk })).toBe(true)
  })

  test('changes conflict blocking only through an explicit version choice', () => {
    const gate = createDraftContentPersistenceGate()
    const disk = createRecord('External edit')
    const local = createRecord('Local edit')

    gate.setConflictState(rootPath, true)
    expect(gate.canPersist({ rootPath, current: local, disk })).toBe(false)

    gate.setConflictState(rootPath, false)
    expect(gate.canPersist({ rootPath, current: local, disk })).toBe(true)
  })
})

function createRecord(contents: string): PersistedWorkspaceRecord {
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: {
      [mainFilePath]: { path: mainFilePath, contents }
    },
    resources: {}
  }
}
