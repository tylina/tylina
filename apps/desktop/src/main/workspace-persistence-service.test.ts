import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

  test('opens a standalone typ file as a file recent entry with its containing folder as workspace root', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-file-'))
    const mainFilePath = join(dir, 'scratch.typ')
    const sessionFilePath = join(dir, 'session-v1.json')
    const service = createWorkspacePersistenceService({
      sessionFilePath,
      now: () => 0,
      selectTypstFile: async () => mainFilePath
    })

    try {
      await writeFile(mainFilePath, '= Scratch\n', 'utf8')

      await expect(service.openTypstFile()).resolves.toEqual({
        workspace: {
          rootPath: dir,
          mainFilePath,
          activeSourceFilePath: mainFilePath,
          files: {
            [mainFilePath]: { path: mainFilePath, contents: '= Scratch\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'file',
          rootPath: mainFilePath,
          mainFilePath,
          label: 'scratch.typ',
          contentSummary: 'Scratch',
          updatedAt: 0
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a workspace folder by scanning typ files and resources', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-folder-'))
    const mainFilePath = join(dir, 'main.typ')
    const chapterFilePath = join(dir, 'chapters', 'one.typ')
    const imagePath = join(dir, 'images', 'logo.svg')
    const sessionFilePath = join(dir, 'session-v1.json')
    const service = createWorkspacePersistenceService({
      sessionFilePath,
      now: () => 0,
      selectWorkspaceFolder: async () => dir
    })

    try {
      await mkdir(join(dir, 'chapters'), { recursive: true })
      await mkdir(join(dir, 'images'), { recursive: true })
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(chapterFilePath, '= Chapter\n', 'utf8')
      await writeFile(imagePath, '<svg />', 'utf8')

      await expect(service.openWorkspaceFolder()).resolves.toEqual({
        workspace: {
          rootPath: dir,
          mainFilePath,
          activeSourceFilePath: mainFilePath,
          files: {
            [chapterFilePath]: { path: chapterFilePath, contents: '= Chapter\n' },
            [mainFilePath]: { path: mainFilePath, contents: '= Main\n' }
          },
          resources: {
            [imagePath]: {
              path: imagePath,
              kind: 'image',
              contentsBase64: Buffer.from('<svg />').toString('base64')
            }
          }
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: dir,
          mainFilePath,
          label: dir.split('/').at(-1),
          updatedAt: 0
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a recent workspace entry and keeps the recorded main file when it still exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-recent-folder-'))
    const mainFilePath = join(dir, 'main.typ')
    const slidesFilePath = join(dir, 'slides.typ')
    const service = createWorkspacePersistenceService({
      sessionFilePath: join(dir, 'session-v1.json'),
      now: () => 100
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(slidesFilePath, '= Slides\n', 'utf8')

      await expect(
        service.openRecentEntry({
          kind: 'workspace',
          rootPath: dir,
          mainFilePath: slidesFilePath,
          label: 'deck',
          updatedAt: 20
        })
      ).resolves.toEqual({
        workspace: {
          rootPath: dir,
          mainFilePath: slidesFilePath,
          activeSourceFilePath: slidesFilePath,
          files: {
            [mainFilePath]: { path: mainFilePath, contents: '= Main\n' },
            [slidesFilePath]: { path: slidesFilePath, contents: '= Slides\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: dir,
          mainFilePath: slidesFilePath,
          label: 'deck',
          updatedAt: 100
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
