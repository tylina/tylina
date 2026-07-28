import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import { readWorkspaceHistoryRecovery } from '../../../src/main/workspace-history/recovery'
import { createWorkspaceHistoryService } from '../../../src/main/workspace-history/service'

describe('workspace history recovery', () => {
  test('materializes the requested file even when the latest version used another Main', async () => {
    const rootPath = '/workspace'
    const mainFilePath = '/workspace/main.typ'
    const historicalMainFilePath = '/workspace/previous-main.typ'
    const service = {
      list: vi.fn().mockResolvedValue([{
        id: '1-aaaaaaaaaaaa',
        mainFilePath: historicalMainFilePath
      }]),
      read: vi.fn().mockResolvedValue({
        entry: { mainFilePath: historicalMainFilePath },
        files: {
          [mainFilePath]: '= Recovered\n'
        }
      })
    }

    await expect(readWorkspaceHistoryRecovery({
      service: service as never,
      rootPath,
      mainFilePath
    })).resolves.toEqual({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      activeSourceFilePath: mainFilePath,
      filePaths: [mainFilePath],
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Recovered\n'
        }
      },
      resources: {}
    })
  })

  test('reads a durable snapshot from the real history object store', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-history-recovery-'))
    const rootPath = join(dir, 'missing-workspace')
    const mainFilePath = join(rootPath, 'main.typ')
    const service = createWorkspaceHistoryService({
      historyDirPath: join(dir, 'history'),
      now: () => 100
    })

    try {
      await service.record({
        rootPath,
        mainFilePath,
        sourceRevision: 7,
        files: { [mainFilePath]: '= Durable recovery\n' }
      })

      await expect(readWorkspaceHistoryRecovery({
        service,
        rootPath,
        mainFilePath
      })).resolves.toMatchObject({
        rootPath,
        mainFilePath,
        files: {
          [mainFilePath]: { contents: '= Durable recovery\n' }
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
