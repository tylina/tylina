import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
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

  test('keeps explicit checkpoints stable across later automatic coalescing', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-checkpoint-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({
      historyDirPath,
      now: () => timestamp
    })

    try {
      const automaticBaseline = await service.record(request('= Before\n', 0))
      const baseline = await service.record({
        ...request('= Before\n', 0),
        mode: 'checkpoint'
      })
      expect(baseline).toEqual({ ...automaticBaseline, checkpoint: true })

      timestamp = 2_000
      const automaticEdit = await service.record(
        request('= Agent edit\n', 1)
      )
      const edit = await service.record({
        ...request('= Agent edit\n', 1),
        mode: 'checkpoint',
        agentEdit: {
          agentId: 'bundled-codex',
          agentSessionId: 'acp-session',
          toolCallId: 'tool-1',
          filePath: '/workspace/main.typ'
        }
      })
      expect(edit?.id).toBe(automaticEdit?.id)
      expect(edit?.checkpoint).toBe(true)
      expect(edit?.agentEdits).toEqual([{
        agentId: 'bundled-codex',
        agentSessionId: 'acp-session',
        toolCallId: 'tool-1',
        filePath: '/workspace/main.typ'
      }])
      await expect(service.read('/workspace', edit!.id)).resolves.toMatchObject({
        entry: edit,
        files: { '/workspace/main.typ': '= Agent edit\n' },
        previousFiles: { '/workspace/main.typ': '= Before\n' }
      })

      timestamp = 3_000
      const later = await service.record(request('= Later edit\n', 2))
      timestamp = 4_000
      const coalescedLater = await service.record(request('= Latest edit\n', 3))
      expect(coalescedLater?.id).toBe(later?.id)
      expect(coalescedLater?.id).not.toBe(edit?.id)
      await expect(service.read('/workspace', edit!.id)).resolves.toMatchObject({
        entry: edit,
        files: { '/workspace/main.typ': '= Agent edit\n' },
        previousFiles: { '/workspace/main.typ': '= Before\n' }
      })
      await expect(
        createWorkspaceHistoryService({ historyDirPath }).list('/workspace')
      ).resolves.toContainEqual(edit)
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('stores full text in deduplicated objects instead of snapshot JSON', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-objects-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => timestamp })
    const sharedText = 'Shared supporting text\n'.repeat(100)

    try {
      const first = await service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 0,
        files: {
          '/workspace/main.typ': '= First\n',
          '/workspace/shared.typ': sharedText
        }
      })
      timestamp = 130_000
      const second = await service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 1,
        files: {
          '/workspace/main.typ': '= Second\n',
          '/workspace/shared.typ': sharedText
        }
      })
      const workspaceKey = createHash('sha256').update('/workspace').digest('hex')
      const workspaceDir = join(historyDirPath, workspaceKey)
      const manifestText = await readFile(
        join(workspaceDir, 'snapshots', `${second!.id}.json`),
        'utf8'
      )
      const manifest = JSON.parse(manifestText)

      expect(manifest.version).toBe(2)
      expect(manifestText).not.toContain(sharedText)
      expect(manifest.files['/workspace/shared.typ']).toEqual({
        hash: createHash('sha256').update(sharedText).digest('hex'),
        byteLength: Buffer.byteLength(sharedText)
      })
      await expect(readdir(join(workspaceDir, 'objects'))).resolves.toHaveLength(3)
      await expect(service.read('/workspace', second!.id)).resolves.toEqual({
        entry: second,
        files: {
          '/workspace/main.typ': '= Second\n',
          '/workspace/shared.typ': sharedText
        },
        previousFiles: {
          '/workspace/main.typ': '= First\n',
          '/workspace/shared.typ': sharedText
        }
      })
      await writeFile(
        join(workspaceDir, 'objects', manifest.files['/workspace/shared.typ'].hash),
        'corrupt',
        'utf8'
      )
      await expect(service.read('/workspace', second!.id)).resolves.toBeNull()
      expect(first).not.toBeNull()
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('discards an unpublished history format without reading snapshot bodies', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-old-format-'))
    const workspaceKey = createHash('sha256').update('/workspace').digest('hex')
    const workspaceDir = join(historyDirPath, workspaceKey)
    const snapshotPath = join(workspaceDir, 'snapshots', '1000-aaaaaaaaaaaa.json')

    try {
      await mkdir(join(workspaceDir, 'snapshots'), { recursive: true })
      await writeFile(join(workspaceDir, 'index.json'), '{"version":1}\n', 'utf8')
      await writeFile(snapshotPath, 'this is deliberately not JSON', 'utf8')

      const service = createWorkspaceHistoryService({ historyDirPath, now: () => 1_000 })
      await expect(service.list('/workspace')).resolves.toEqual([])
      await expect(readFile(snapshotPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('keeps the initial and newest entries within the per-workspace version limit', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-retention-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({
      historyDirPath,
      now: () => timestamp,
      retention: { maxEntries: 2 }
    })

    try {
      const first = await service.record(request('= First\n', 0))
      timestamp = 130_000
      await service.record(request('= Second\n', 1))
      timestamp = 260_000
      const newest = await service.record(request('= Newest\n', 2))
      await expect(service.list('/workspace')).resolves.toEqual([newest, first])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('removes the oldest inactive workspace when the global history budget is exceeded', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-global-retention-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({
      historyDirPath,
      now: () => timestamp,
      retention: { maxTotalBytes: 1_200 }
    })

    try {
      await service.record({
        rootPath: '/old',
        mainFilePath: '/old/main.typ',
        sourceRevision: 0,
        files: { '/old/main.typ': 'Old\n'.repeat(128) }
      })
      timestamp = 2_000
      const active = await service.record({
        rootPath: '/active',
        mainFilePath: '/active/main.typ',
        sourceRevision: 0,
        files: { '/active/main.typ': 'Active\n'.repeat(128) }
      })

      await expect(service.list('/old')).resolves.toEqual([])
      await expect(service.list('/active')).resolves.toEqual([active])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('does not record main-file switches or file insertion-order changes as versions', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-stable-content-'))
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => 1_000 })
    const initial = {
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      sourceRevision: 0,
      files: {
        '/workspace/main.typ': '= Main\n',
        '/workspace/chapter.typ': '= Chapter\n'
      }
    }

    try {
      const first = await service.record(initial)
      await expect(service.record({
        ...initial,
        mainFilePath: '/workspace/chapter.typ',
        sourceRevision: 1,
        files: {
          '/workspace/chapter.typ': '= Chapter\n',
          '/workspace/main.typ': '= Main\n'
        }
      })).resolves.toBeNull()
      await expect(service.list('/workspace')).resolves.toEqual([first])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('records file renames and moves as path changes even when contents stay the same', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-path-changes-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => timestamp })
    const contents = '= Chapter\n'

    try {
      await service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 0,
        files: {
          '/workspace/main.typ': '= Main\n',
          '/workspace/chapter.typ': contents
        }
      })

      timestamp = 130_000
      const renamed = await service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 1,
        files: {
          '/workspace/main.typ': '= Main\n',
          '/workspace/introduction.typ': contents
        }
      })
      expect(renamed?.changes).toEqual([
        {
          path: '/workspace/chapter.typ',
          kind: 'deleted',
          addedLines: 0,
          removedLines: 1
        },
        {
          path: '/workspace/introduction.typ',
          kind: 'added',
          addedLines: 1,
          removedLines: 0
        }
      ])

      timestamp = 260_000
      const moved = await service.record({
        rootPath: '/workspace',
        mainFilePath: '/workspace/main.typ',
        sourceRevision: 2,
        files: {
          '/workspace/main.typ': '= Main\n',
          '/workspace/sections/introduction.typ': contents
        }
      })
      expect(moved?.changes).toEqual([
        {
          path: '/workspace/introduction.typ',
          kind: 'deleted',
          addedLines: 0,
          removedLines: 1
        },
        {
          path: '/workspace/sections/introduction.typ',
          kind: 'added',
          addedLines: 1,
          removedLines: 0
        }
      ])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('removes the coalesced edit when content returns to the preceding version', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-reverted-edit-'))
    let timestamp = 1_000
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => timestamp })
    const initial = request('= Initial\n', 0)

    try {
      const first = await service.record(initial)
      timestamp = 2_000
      await service.record(request('= Temporary edit\n', 1))
      timestamp = 3_000
      await expect(service.record(request('= Initial\n', 2))).resolves.toBeNull()
      await expect(service.list('/workspace')).resolves.toEqual([first])
    } finally {
      await rm(historyDirPath, { recursive: true, force: true })
    }
  })

  test('removes index entries that contain no file changes', async () => {
    const historyDirPath = await mkdtemp(join(tmpdir(), 'tylina-history-empty-entry-'))
    const service = createWorkspaceHistoryService({ historyDirPath, now: () => 1_000 })

    try {
      const first = await service.record(request('= Initial\n', 0))
      if (!first) throw new Error('expected initial history entry')
      const workspaceKey = createHash('sha256').update('/workspace').digest('hex')
      const indexPath = join(historyDirPath, workspaceKey, 'index.json')
      const index = JSON.parse(await readFile(indexPath, 'utf8'))
      index.entries.push({
        ...first,
        id: `2000-${'b'.repeat(12)}`,
        createdAt: 2_000,
        updatedAt: 2_000,
        contentHash: 'b'.repeat(64),
        changes: []
      })
      await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8')

      await expect(service.list('/workspace')).resolves.toEqual([first])
      await expect(readFile(indexPath, 'utf8').then((text) => JSON.parse(text).entries))
        .resolves.toEqual([first])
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
        },
        mode: 'checkpoint',
        agentEdit: {
          agentId: 'bundled-codex',
          agentSessionId: 'acp-session',
          toolCallId: 'tool-1',
          filePath: '/workspace/old/chapter.typ'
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
        ],
        agentEdits: [{
          agentId: 'bundled-codex',
          agentSessionId: 'acp-session',
          toolCallId: 'tool-1',
          filePath: '/workspace/new/chapter.typ'
        }]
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
