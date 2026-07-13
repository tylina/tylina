import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

import { createWorkspaceHistoryService } from '../../../src/main/workspace-history/service'

describe('workspace history service', () => {
  test('persists, deduplicates, coalesces, and reads workspace versions', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({
      historyDirPath,
      now: () => timestamp
    })
    const initial = request('= Initial\n', 0)

    try {
      const first = await service.record(initial)
      expect(first?.changes).toEqual([{
        path: '/workspace/main.typ',
        kind: 'added',
        addedLines: 1,
        removedLines: 0
      }])
      expect(await service.record(initial)).toBeNull()

      timestamp = 2_000
      const second = await service.record(request('= First edit\n', 1))
      timestamp = 3_000
      const coalesced = await service.record(request('= Second edit\nExtra\n', 2))

      expect(coalesced?.id).toBe(second?.id)
      expect(coalesced?.createdAt).toBe(2_000)
      expect(coalesced?.updatedAt).toBe(3_000)
      expect(coalesced?.changes).toEqual([{
        path: '/workspace/main.typ',
        kind: 'modified',
        addedLines: 2,
        removedLines: 1
      }])
      expect(await service.list('/workspace')).toEqual([coalesced, first])
      expect(await service.read('/workspace', coalesced!.id)).toEqual({
        entry: coalesced,
        files: { '/workspace/main.typ': '= Second edit\nExtra\n' },
        previousFiles: { '/workspace/main.typ': '= Initial\n' }
      })

      timestamp = 130_000
      const third = await service.record(request('= Later edit\n', 3))
      expect(third?.id).not.toBe(coalesced?.id)
      expect(await createWorkspaceHistoryService({ historyDirPath }).list('/workspace'))
        .toEqual([third, coalesced, first])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('rejects snapshots whose files escape the workspace root', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-invalid-'))
    const service = createWorkspaceHistoryService({ historyDirPath })
    try {
      await expect(service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 0,
        files: {
          '/workspace/main.typ': '= Main\n',
          '/outside.typ': '= Outside\n'
        }
      })).resolves.toBeNull()
      await expect(service.list('/workspace')).resolves.toEqual([])
      await expect(service.read('/workspace', '../index')).resolves.toBeNull()
      await expect(service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 0,
        files: {
          '/workspace/main.typ': '= Main\n',
          '/workspace/..notes.txt': 'Notes\n'
        }
      })).resolves.not.toBeNull()
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('moves every stored version when a workspace root is renamed', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-move-'))
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => 1_000 })
    try {
      const first = await service.record({
        rootPath: '/workspace/old',
        mainFilePath: '/workspace/old/main.typ',
        sourceRevision: 0,
        files: {
          '/workspace/old/main.typ': '= Main\n',
          '/workspace/old/chapter.typ': '= Chapter\n'
        }
      })

      await service.moveWorkspace('/workspace/old', '/workspace/new')

      await expect(service.list('/workspace/old')).resolves.toEqual([])
      await expect(service.list('/workspace/new')).resolves.toEqual([{
        ...first,
        mainFilePath: '/workspace/new/main.typ',
        changes: [
          { ...first!.changes[0], path: '/workspace/new/chapter.typ' },
          { ...first!.changes[1], path: '/workspace/new/main.typ' }
        ]
      }])
      await expect(service.read('/workspace/new', first!.id)).resolves.toMatchObject({
        files: {
          '/workspace/new/main.typ': '= Main\n',
          '/workspace/new/chapter.typ': '= Chapter\n'
        }
      })
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('deletes all stored versions for an app-owned draft', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-delete-'))
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => 1_000 })
    try {
      await service.record(request('= Draft\n', 0))
      await service.deleteWorkspace('/workspace')
      await expect(service.list('/workspace')).resolves.toEqual([])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })
})

function request(contents: string, sourceRevision: number) {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    sourceRevision,
    files: { '/workspace/main.typ': contents }
  }
}
