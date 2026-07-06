import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test } from 'vitest'

import type { PersistedWorkspaceSession } from '../shared/workspace-persistence'
import { createWorkspacePersistenceService } from './workspace-persistence-service'

const sessionFixture: PersistedWorkspaceSession = {
  version: 1,
  updatedAt: 123,
  sidebarCollapsed: true,
  currentWorkspaceRootPath: '/untitled',
  activeSourceFilePath: '/untitled/notes.typ',
  mode: 'split',
  workspaces: [
    {
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      activeSourceFilePath: '/untitled/notes.typ',
      files: {
        '/untitled/main.typ': { path: '/untitled/main.typ', contents: '= Main\n' },
        '/untitled/notes.typ': { path: '/untitled/notes.typ', contents: '= Notes\n' }
      },
      resources: {}
    }
  ],
  recentEntries: [
    {
      kind: 'untitled',
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      label: 'Untitled',
      updatedAt: 123
    }
  ]
}

describe('workspace persistence service', () => {
  test('returns null before a session file exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-missing-'))
    const service = createWorkspacePersistenceService({
      sessionFilePath: join(dir, 'session-v1.json')
    })

    try {
      await expect(service.loadSession()).resolves.toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('saves and loads the persisted workspace session as app data JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-roundtrip-'))
    const sessionFilePath = join(dir, 'nested', 'session-v1.json')
    const service = createWorkspacePersistenceService({ sessionFilePath })

    try {
      await service.saveSession(sessionFixture)

      await expect(service.loadSession()).resolves.toEqual(sessionFixture)
      await expect(readFile(sessionFilePath, 'utf8')).resolves.toContain(
        '"/untitled/notes.typ"'
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('ignores corrupt or schema-invalid session files instead of crashing startup', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-invalid-'))
    const sessionFilePath = join(dir, 'session-v1.json')
    const service = createWorkspacePersistenceService({ sessionFilePath })

    try {
      await writeFile(sessionFilePath, '{"version":1,"workspaces":[]', 'utf8')
      await expect(service.loadSession()).resolves.toBeNull()

      await writeFile(sessionFilePath, '{"version":2,"workspaces":[]}', 'utf8')
      await expect(service.loadSession()).resolves.toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
