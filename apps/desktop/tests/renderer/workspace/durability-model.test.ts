import { describe, expect, test } from 'vitest'

import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  applyExternalWorkspaceConflictVersion,
  createWorkspaceSaveRecord,
  findConcurrentWorkspaceChanges,
  isWorkspaceContentDirty
} from '../../../../../packages/editor/src/workspace/durability-model'

describe('workspace durability model', () => {
  test('empty directory edits are dirty and their metadata is retained for saving', () => {
    const baseline = { ...createWorkspace('Same text'), folders: [] }
    const current = { ...baseline, folders: ['/workspace/empty'] }
    expect(isWorkspaceContentDirty({ current, baseline })).toBe(true)
    expect(isWorkspaceContentDirty({ current: baseline, baseline: current })).toBe(true)
    expect(createWorkspaceSaveRecord(current).folders).toEqual(['/workspace/empty'])
  })

  test('selecting an external directory conflict preserves unrelated local directories and source', () => {
    const current = { ...createWorkspace('Local text'), folders: ['/workspace/local', '/workspace/conflict'] }
    const external = { ...createWorkspace('External text'), folders: ['/workspace/external'] }
    const accepted = applyExternalWorkspaceConflictVersion({ current, external, paths: ['/workspace/conflict', '/workspace/external'] })
    expect(new Set(accepted.folders)).toEqual(new Set(['/workspace/local', '/workspace/external']))
    expect(accepted.files['/workspace/main.typ'].contents).toBe('Local text')
  })

  test('distinguishes an ordinary disk refresh from a concurrent edit conflict', () => {
    const previousDisk = createWorkspace('before')
    expect(findConcurrentWorkspaceChanges({
      current: createWorkspace('before'),
      previousDisk,
      nextDisk: createWorkspace('outside')
    })).toEqual([])
    expect(findConcurrentWorkspaceChanges({
      current: createWorkspace('inside'),
      previousDisk,
      nextDisk: createWorkspace('outside')
    })).toEqual(['/workspace/main.typ'])
  })

  test('reports clean content after the saved baseline catches up', () => {
    expect(isWorkspaceContentDirty({
      current: createWorkspace('after'),
      baseline: createWorkspace('before')
    })).toBe(true)
    expect(isWorkspaceContentDirty({
      current: createWorkspace('after'),
      baseline: createWorkspace('after')
    })).toBe(false)
  })

  test('takes external content only for conflicted paths', () => {
    const current = createWorkspace('Local main')
    current.files['/workspace/local.typ'] = {
      path: '/workspace/local.typ',
      contents: 'Local-only edit'
    }
    current.files['/workspace/note.typ'] = {
      path: '/workspace/note.typ',
      contents: 'Local note'
    }
    current.filePaths = [
      '/workspace/main.typ',
      '/workspace/local.typ',
      '/workspace/note.typ'
    ]
    const external = createWorkspace('External main')
    external.files['/workspace/note.typ'] = {
      path: '/workspace/note.typ',
      contents: 'External note'
    }
    external.files['/workspace/external.typ'] = {
      path: '/workspace/external.typ',
      contents: 'External-only edit'
    }
    external.filePaths = [
      '/workspace/main.typ',
      '/workspace/note.typ',
      '/workspace/external.typ'
    ]

    const resolved = applyExternalWorkspaceConflictVersion({
      current,
      external,
      paths: ['/workspace/main.typ', '/workspace/note.typ']
    })

    expect(resolved.files['/workspace/main.typ']?.contents).toBe('External main')
    expect(resolved.files['/workspace/note.typ']?.contents).toBe('External note')
    expect(resolved.files['/workspace/local.typ']?.contents).toBe('Local-only edit')
    expect(resolved.files['/workspace/external.typ']).toBeUndefined()
    expect(resolved.filePaths).toEqual([
      '/workspace/main.typ',
      '/workspace/local.typ',
      '/workspace/note.typ'
    ])
  })

  test('does not treat the disk-only file tree resource index as editable content', () => {
    const current = createWorkspace('same')
    current.resources = Object.fromEntries(
      Array.from({ length: 6_000 }, (_, index) => {
        const path = `/workspace/assets/image-${index}.png`
        return [path, { path, kind: 'image' as const }]
      })
    )

    expect(isWorkspaceContentDirty({
      current,
      baseline: createWorkspace('same')
    })).toBe(false)
  })

  test('sends only materialized content and memory resource overlays to save', () => {
    const workspace = createWorkspace('edited')
    workspace.rootAccess = 'filesystem'
    workspace.filePaths = [
      '/workspace/main.typ',
      '/workspace/chapters/one.typ',
      '/workspace/assets/cover.png',
      '/workspace/assets/new.png'
    ]
    workspace.folders = ['/workspace/chapters', '/workspace/assets']
    workspace.resources = {
      '/workspace/assets/cover.png': {
        path: '/workspace/assets/cover.png',
        kind: 'image'
      },
      '/workspace/assets/new.png': {
        path: '/workspace/assets/new.png',
        kind: 'image',
        contentsBase64: 'aW1hZ2U='
      }
    }

    expect(createWorkspaceSaveRecord(workspace)).toEqual({
      filePaths: workspace.filePaths, folders: workspace.folders,
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      rootAccess: 'filesystem',
      activeSourceFilePath: '/workspace/main.typ',
      files: workspace.files,
      resources: {
        '/workspace/assets/new.png': {
          path: '/workspace/assets/new.png',
          kind: 'image',
          contentsBase64: 'aW1hZ2U='
        }
      }
    })
  })
})

function createWorkspace(contents: string): PersistedWorkspaceRecord {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    activeSourceFilePath: '/workspace/main.typ',
    files: {
      '/workspace/main.typ': { path: '/workspace/main.typ', contents }
    },
    resources: {}
  }
}
