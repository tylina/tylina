import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'

import type { PersistedWorkspaceSession } from '../../../src/shared/workspace-persistence'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

const draftId = '20260706-154530'
const draftRootPath = `/drafts/${draftId}`
const draftMainFilePath = `${draftRootPath}/main.typ`

const sessionFixture: PersistedWorkspaceSession = {
  version: 1,
  updatedAt: 123,
  sidebarCollapsed: true,
  currentWorkspaceRootPath: draftRootPath,
  activeSourceFilePath: draftMainFilePath,
  mode: 'split',
  workspaces: [
    {
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      activeSourceFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: { path: draftMainFilePath, contents: '= Main\n' }
      },
      resources: {}
    }
  ],
  recentEntries: [
    {
      kind: 'untitled',
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      updatedAt: 123
    }
  ]
}

describe('workspace persistence service', () => {
  test('returns null before a session file exists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-missing-'))
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await expect(service.loadSession()).resolves.toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('saves and loads the persisted workspace session as app data JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-roundtrip-'))
    const settingsFilePath = join(dir, 'v1', 'settings.json')
    const recentFilePath = join(dir, 'v1', 'recent.json')
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const service = createWorkspacePersistenceService({
      settingsFilePath,
      recentFilePath,
      draftsDirPath
    })

    try {
      await service.saveSession(sessionFixture)

      await expect(service.loadSession()).resolves.toEqual(sessionFixture)
      await expect(readFile(settingsFilePath, 'utf8')).resolves.toContain('"mode": "split"')
      await expect(readFile(recentFilePath, 'utf8')).resolves.toContain(draftMainFilePath)
      await expect(readFile(join(draftsDirPath, draftId, 'main.typ'), 'utf8')).resolves.toBe(
        '= Main\n'
      )
      await expect(
        readFile(join(draftsDirPath, draftId, 'metadata.json'), 'utf8')
      ).resolves.toContain('"title": null')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('stores only metadata for external workspaces and restores content from its original path', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-external-session-metadata-'))
    const workspaceRootPath = join(dir, 'project')
    const mainFilePath = join(workspaceRootPath, 'main.typ')
    const notesPath = join(workspaceRootPath, 'notes.md')
    const imagePath = join(workspaceRootPath, 'large-image.bin')
    const settingsFilePath = join(dir, 'v1', 'settings.json')
    const recentFilePath = join(dir, 'v1', 'recent.json')
    const draftsDirPath = join(dir, 'v1', 'drafts')
    await mkdir(workspaceRootPath, { recursive: true })
    await writeFile(mainFilePath, '= Saved on disk\n', 'utf8')
    await writeFile(notesPath, '# Saved notes\n', 'utf8')
    await writeFile(imagePath, Buffer.from([0, 1, 2, 3]))
    const service = createWorkspacePersistenceService({
      settingsFilePath,
      recentFilePath,
      draftsDirPath
    })
    const session: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 456,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: workspaceRootPath,
      activeSourceFilePath: notesPath,
      mode: 'document',
      workspaces: [{
        rootPath: workspaceRootPath,
        mainFilePath,
        activeSourceFilePath: notesPath,
        files: {
          [mainFilePath]: { path: mainFilePath, contents: '= In-memory source must not be copied\n' },
          [notesPath]: { path: notesPath, contents: '# In-memory notes must not be copied\n' }
        },
        resources: {
          [imagePath]: {
            path: imagePath,
            kind: 'other',
            contentsBase64: Buffer.alloc(1024, 7).toString('base64')
          }
        }
      }],
      recentEntries: [{
        kind: 'workspace',
        rootPath: workspaceRootPath,
        mainFilePath,
        label: 'project',
        updatedAt: 456
      }]
    }

    try {
      await service.saveSession(session)

      const recentText = await readFile(recentFilePath, 'utf8')
      expect(recentText).not.toContain('In-memory source must not be copied')
      expect(recentText).not.toContain('In-memory notes must not be copied')
      expect(recentText).not.toContain(Buffer.alloc(1024, 7).toString('base64'))

      await writeFile(mainFilePath, '= Changed after session save\n', 'utf8')
      await writeFile(notesPath, '# Changed after session save\n', 'utf8')
      await expect(service.loadSession()).resolves.toMatchObject({
        currentWorkspaceRootPath: workspaceRootPath,
        activeSourceFilePath: notesPath,
        workspaces: [{
          rootPath: workspaceRootPath,
          activeSourceFilePath: notesPath,
          files: {
            [mainFilePath]: { contents: '= Changed after session save\n' },
            [notesPath]: { contents: '# Changed after session save\n' }
          }
        }]
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('saves and loads an untitled draft template as a whole directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-template-draft-roundtrip-'))
    const settingsFilePath = join(dir, 'v1', 'settings.json')
    const recentFilePath = join(dir, 'v1', 'recent.json')
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const service = createWorkspacePersistenceService({
      settingsFilePath,
      recentFilePath,
      draftsDirPath
    })
    const templateSession: PersistedWorkspaceSession = {
      ...sessionFixture,
      workspaces: [
        {
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          activeSourceFilePath: `${draftRootPath}/sections/intro.typ`,
          files: {
            [draftMainFilePath]: { path: draftMainFilePath, contents: '= Main\n' },
            [`${draftRootPath}/sections/intro.typ`]: {
              path: `${draftRootPath}/sections/intro.typ`,
              contents: 'Intro\n'
            }
          },
          resources: {
            [`${draftRootPath}/images/logo.svg`]: {
              path: `${draftRootPath}/images/logo.svg`,
              kind: 'image',
              contentsBase64: Buffer.from('<svg />').toString('base64')
            },
            [`${draftRootPath}/data/table.csv`]: {
              path: `${draftRootPath}/data/table.csv`,
              kind: 'data',
              contentsBase64: Buffer.from('x,y\n').toString('base64')
            },
            [`${draftRootPath}/assets/blob.bin`]: {
              path: `${draftRootPath}/assets/blob.bin`,
              kind: 'other',
              contentsBase64: Buffer.from([0, 1, 2, 3]).toString('base64')
            }
          }
        }
      ]
    }

    try {
      await service.saveSession(templateSession)

      await expect(readFile(join(draftsDirPath, draftId, 'main.typ'), 'utf8')).resolves.toBe(
        '= Main\n'
      )
      await expect(
        readFile(join(draftsDirPath, draftId, 'sections', 'intro.typ'), 'utf8')
      ).resolves.toBe('Intro\n')
      await expect(
        readFile(join(draftsDirPath, draftId, 'images', 'logo.svg'), 'utf8')
      ).resolves.toBe('<svg />')
      await expect(
        readFile(join(draftsDirPath, draftId, 'data', 'table.csv'), 'utf8')
      ).resolves.toBe('x,y\n')
      await expect(service.loadSession()).resolves.toMatchObject({
        workspaces: [
          {
            rootPath: draftRootPath,
            mainFilePath: draftMainFilePath,
            activeSourceFilePath: `${draftRootPath}/sections/intro.typ`,
            files: {
              [draftMainFilePath]: { path: draftMainFilePath, contents: '= Main\n' },
              [`${draftRootPath}/data/table.csv`]: {
                path: `${draftRootPath}/data/table.csv`,
                contents: 'x,y\n'
              },
              [`${draftRootPath}/images/logo.svg`]: {
                path: `${draftRootPath}/images/logo.svg`,
                contents: '<svg />'
              },
              [`${draftRootPath}/sections/intro.typ`]: {
                path: `${draftRootPath}/sections/intro.typ`,
                contents: 'Intro\n'
              }
            },
            resources: {
              [`${draftRootPath}/assets/blob.bin`]: {
                path: `${draftRootPath}/assets/blob.bin`,
                kind: 'other',
                contentsBase64: Buffer.from([0, 1, 2, 3]).toString('base64')
              }
            }
          }
        ]
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('ignores corrupt or schema-invalid settings and recent files instead of crashing startup', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-invalid-'))
    const settingsFilePath = join(dir, 'v1', 'settings.json')
    const recentFilePath = join(dir, 'v1', 'recent.json')
    const service = createWorkspacePersistenceService({
      settingsFilePath,
      recentFilePath,
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await mkdir(join(dir, 'v1'), { recursive: true })
      await writeFile(settingsFilePath, '{"version":1,', 'utf8')
      await writeFile(recentFilePath, '{"version":1,"recentEntries":[]}', 'utf8')
      await expect(service.loadSession()).resolves.toBeNull()

      await writeFile(settingsFilePath, '{"version":1,"sidebarCollapsed":true}', 'utf8')
      await writeFile(recentFilePath, '{"version":2,"recentEntries":[]}', 'utf8')
      await expect(service.loadSession()).resolves.toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a standalone typ file as a file recent entry with its containing folder as workspace root', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-file-'))
    const mainFilePath = join(dir, 'scratch.typ')
    const importedFilePath = join(dir, 'template.typ')
    const importedSource = '#let imported = [Imported]\n'
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 0,
      selectTypstFile: async () => mainFilePath
    })

    try {
      await writeFile(mainFilePath, '#import "template.typ": imported\n#imported\n', 'utf8')
      await writeFile(importedFilePath, importedSource, 'utf8')

      await expect(service.openTypstFile()).resolves.toEqual({
        workspace: {
          rootPath: dir,
          mainFilePath,
          rootAccess: 'filesystem',
          activeSourceFilePath: mainFilePath,
          filePaths: [mainFilePath],
          files: {
            [mainFilePath]: {
              path: mainFilePath,
              contents: '#import "template.typ": imported\n#imported\n'
            }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'file',
          rootPath: mainFilePath,
          mainFilePath,
          label: 'scratch.typ',
          contentSummary: '#import "template.typ": imported',
          updatedAt: 0
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a Typst path supplied by the operating system without a file picker', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-system-file-'))
    const mainFilePath = join(dir, 'Paper.TYP')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 7
    })

    try {
      await writeFile(mainFilePath, '= Opened by system\n', 'utf8')
      const result = await service.openTypstPath(mainFilePath)
      expect(result?.workspace.mainFilePath).toBe(mainFilePath)
      expect(result?.recentEntry).toMatchObject({
        kind: 'file',
        mainFilePath,
        updatedAt: 7
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('does not copy sibling files or unloaded folder contents into workspace IPC results', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-bounded-workspace-open-'))
    const mainFilePath = join(dir, 'main.typ')
    const notesPath = join(dir, 'notes.md')
    const imagePath = join(dir, 'poster.png')
    const notes = `# Notes\n${'bounded-text-marker '.repeat(100_000)}`
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      selectTypstFile: async () => mainFilePath,
      selectWorkspaceFolder: async () => dir
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(notesPath, notes, 'utf8')
      await writeFile(imagePath, Buffer.alloc(2 * 1024 * 1024, 17))

      const singleFile = await service.openTypstFile()
      expect(singleFile?.workspace.filePaths).toEqual([mainFilePath])
      expect(singleFile?.workspace.resources).toEqual({})
      expect(JSON.stringify(singleFile)).not.toContain('bounded-text-marker')

      const folder = await service.openWorkspaceFolder()
      expect(folder?.workspace.filePaths).toEqual(expect.arrayContaining([mainFilePath, notesPath]))
      expect(folder?.workspace.files[notesPath]).toBeUndefined()
      expect(folder?.workspace.resources[imagePath]?.contentsBase64).toBeUndefined()
      expect(JSON.stringify(folder)).not.toContain('bounded-text-marker')
      expect(JSON.stringify(folder).length).toBeLessThan(20_000)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens either a typ file or a workspace folder through the unified workspace item picker', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-item-'))
    const filePath = join(dir, 'standalone.typ')
    const folderPath = join(dir, 'paper')
    const folderMainFilePath = join(folderPath, 'main.typ')
    let selected:
      | { kind: 'file'; path: string }
      | { kind: 'workspace'; path: string }
      | null = { kind: 'file', path: filePath }
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 0,
      selectWorkspaceItem: async () => selected
    })

    try {
      await mkdir(folderPath, { recursive: true })
      await writeFile(filePath, '= Standalone\n', 'utf8')
      await writeFile(folderMainFilePath, '= Main\n', 'utf8')

      await expect(service.openWorkspaceItem()).resolves.toMatchObject({
        workspace: {
          rootPath: dir,
          mainFilePath: filePath
        },
        recentEntry: {
          kind: 'file',
          rootPath: filePath,
          mainFilePath: filePath,
          label: 'standalone.typ'
        }
      })

      selected = { kind: 'workspace', path: folderPath }
      await expect(service.openWorkspaceItem()).resolves.toMatchObject({
        workspace: {
          rootPath: folderPath,
          mainFilePath: null
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: folderPath,
          mainFilePath: null,
          label: 'paper'
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('starts workspace pickers in the parent directory of the last external recent item', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-item-default-path-'))
    const projectsDir = join(dir, 'projects')
    const previousWorkspacePath = join(projectsDir, 'previous-paper')
    const previousMainFilePath = join(previousWorkspacePath, 'main.typ')
    const nextWorkspacePath = join(projectsDir, 'next-paper')
    const olderFilePath = join(dir, 'older.typ')
    let workspacePickerDefaultPath: string | null = null
    let folderPickerDefaultPath: string | null = null
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 0,
      selectWorkspaceItem: async (options) => {
        workspacePickerDefaultPath = options?.defaultPath ?? null
        return { kind: 'workspace', path: nextWorkspacePath }
      },
      selectWorkspaceFolder: async (options) => {
        folderPickerDefaultPath = options?.defaultPath ?? null
        return null
      }
    })
    const sessionWithExternalRecent: PersistedWorkspaceSession = {
      ...sessionFixture,
      currentWorkspaceRootPath: previousWorkspacePath,
      activeSourceFilePath: previousMainFilePath,
      workspaces: [
        {
          rootPath: previousWorkspacePath,
          mainFilePath: previousMainFilePath,
          activeSourceFilePath: previousMainFilePath,
          files: {
            [previousMainFilePath]: {
              path: previousMainFilePath,
              contents: '= Previous\n'
            }
          },
          resources: {}
        }
      ],
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: 'Untitled',
          updatedAt: 300
        },
        {
          kind: 'workspace',
          rootPath: previousWorkspacePath,
          mainFilePath: previousMainFilePath,
          label: 'previous-paper',
          updatedAt: 200
        },
        {
          kind: 'file',
          rootPath: olderFilePath,
          mainFilePath: olderFilePath,
          label: 'older.typ',
          updatedAt: 100
        }
      ]
    }

    try {
      await mkdir(nextWorkspacePath, { recursive: true })
      await writeFile(join(nextWorkspacePath, 'main.typ'), '= Next\n', 'utf8')
      await service.saveSession(sessionWithExternalRecent)

      await expect(service.openWorkspaceItem()).resolves.toMatchObject({
        workspace: {
          rootPath: nextWorkspacePath,
          mainFilePath: null
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: nextWorkspacePath,
          label: 'next-paper'
        }
      })
      await service.openWorkspaceFolder()

      expect(workspacePickerDefaultPath).toBe(projectsDir)
      expect(folderPickerDefaultPath).toBe(projectsDir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a new workspace folder without choosing a main file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-folder-'))
    const mainFilePath = join(dir, 'main.typ')
    const chapterFilePath = join(dir, 'chapters', 'one.typ')
    const imagePath = join(dir, 'images', 'logo.svg')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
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
          mainFilePath: null,
          rootAccess: 'filesystem',
          diskRevision: expect.any(String),
          activeSourceFilePath: null,
          filePaths: [chapterFilePath, imagePath, mainFilePath],
          folders: [join(dir, 'chapters'), join(dir, 'images')],
          files: {
            [chapterFilePath]: { path: chapterFilePath, contents: '= Chapter\n' },
            [mainFilePath]: { path: mainFilePath, contents: '= Main\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: dir,
          mainFilePath: null,
          label: dir.split('/').at(-1),
          contentSummary: null,
          updatedAt: 0
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('loads UTF-8 text as editable files and keeps binary data as resources', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-folder-other-file-'))
    const notesPath = join(dir, 'notes.md')
    const binaryPath = join(dir, 'blob.bin')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 0,
      selectWorkspaceFolder: async () => dir
    })

    try {
      await writeFile(join(dir, 'main.typ'), '= Main\n', 'utf8')
      await writeFile(notesPath, '# Notes\n', 'utf8')
      await writeFile(binaryPath, Buffer.from([0, 1, 2, 3]))

      const opened = await service.openWorkspaceFolder()
      expect(opened).toMatchObject({
        workspace: {
          rootPath: dir,
          filePaths: expect.arrayContaining([notesPath]),
          resources: {
            [binaryPath]: {
              path: binaryPath,
              kind: 'other'
            }
          }
        }
      })
      expect(opened?.workspace.files[notesPath]).toBeUndefined()
      await expect(service.readWorkspaceTextFile({ rootPath: dir, path: notesPath }))
        .resolves.toEqual({ path: notesPath, contents: '# Notes\n' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('hides .git internals without hiding ordinary dotfiles', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-folder-git-'))
    const gitConfigPath = join(dir, '.git', 'config')
    const gitignorePath = join(dir, '.gitignore')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      selectWorkspaceFolder: async () => dir
    })

    try {
      await mkdir(join(dir, '.git'), { recursive: true })
      await writeFile(join(dir, 'main.typ'), '= Main\n', 'utf8')
      await writeFile(gitConfigPath, '[core]\n', 'utf8')
      await writeFile(gitignorePath, 'out/\n', 'utf8')

      const result = await service.openWorkspaceFolder()
      expect(result?.workspace.filePaths).toContain(gitignorePath)
      await expect(service.readWorkspaceTextFile({ rootPath: dir, path: gitignorePath }))
        .resolves.toEqual({ path: gitignorePath, contents: 'out/\n' })
      expect(result?.workspace.files[gitConfigPath]).toBeUndefined()
      expect(result?.workspace.resources[gitConfigPath]).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('creates renames and deletes workspace file tree entries on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-file-tree-mutations-'))
    const mainFilePath = join(dir, 'main.typ')
    const sectionsDir = join(dir, 'sections')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      const createdFolder = await service.createWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        parentPath: dir,
        name: 'sections',
        kind: 'folder'
      })
      expect(createdFolder?.rootPath).toBe(dir)
      expect(createdFolder?.folders).toContain(sectionsDir)

      const createdFilePath = join(sectionsDir, 'intro.typ')
      const createdFile = await service.createWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        parentPath: sectionsDir,
        name: 'intro.typ',
        kind: 'file'
      })
      expect(createdFile?.files[createdFilePath]).toEqual({
        path: createdFilePath,
        contents: ''
      })

      const renamedFilePath = join(sectionsDir, 'opening.typ')
      const renamedFile = await service.renameWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        path: createdFilePath,
        name: 'opening.typ'
      })
      expect(renamedFile?.pathMove).toEqual({ fromPath: createdFilePath, toPath: renamedFilePath })
      expect(renamedFile?.workspace.files[createdFilePath]).toBeUndefined()
      expect(renamedFile?.workspace.files[renamedFilePath]).toEqual({
        path: renamedFilePath,
        contents: ''
      })

      const renamedFolderPath = join(dir, 'chapters')
      const movedMainFilePath = join(renamedFolderPath, 'opening.typ')
      const renamedFolder = await service.renameWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: renamedFilePath,
        path: sectionsDir,
        name: 'chapters'
      })
      expect(renamedFolder?.pathMove).toEqual({ fromPath: sectionsDir, toPath: renamedFolderPath })
      expect(renamedFolder?.workspace.mainFilePath).toBe(movedMainFilePath)
      expect(renamedFolder?.workspace.files[movedMainFilePath]).toEqual({
        path: movedMainFilePath,
        contents: ''
      })

      const deletedFolder = await service.deleteWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: movedMainFilePath,
        path: renamedFolderPath
      })
      expect(deletedFolder?.mainFilePath).toBeNull()
      expect(deletedFolder?.files[movedMainFilePath]).toBeUndefined()
      await expect(readFile(movedMainFilePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('moves workspace entries and copies external drops without overwriting conflicts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-file-tree-transfer-'))
    const externalDir = await mkdtemp(join(tmpdir(), 'tylina-file-tree-external-'))
    const mainFilePath = join(dir, 'main.typ')
    const chaptersDir = join(dir, 'chapters')
    const assetsDir = join(dir, 'assets')
    const movedMainFilePath = join(chaptersDir, 'main.typ')
    const externalNotesPath = join(externalDir, 'notes.md')
    const externalFolderPath = join(externalDir, 'figures')
    const externalEmptyFolderPath = join(externalFolderPath, 'empty')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await mkdir(chaptersDir)
      await mkdir(assetsDir)
      await mkdir(externalEmptyFolderPath, { recursive: true })
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(externalNotesPath, '# Notes\n', 'utf8')
      await writeFile(join(externalFolderPath, 'plot.json'), '{"x":1}\n', 'utf8')

      const moved = await service.moveWorkspaceEntry({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        path: mainFilePath,
        targetParentPath: chaptersDir
      })
      expect(moved?.pathMove).toEqual({
        fromPath: mainFilePath,
        toPath: movedMainFilePath
      })
      expect(moved?.workspace.mainFilePath).toBe(movedMainFilePath)
      await expect(readFile(movedMainFilePath, 'utf8')).resolves.toBe('= Main\n')

      const imported = await service.importWorkspaceEntries({
        rootPath: dir,
        currentMainFilePath: movedMainFilePath,
        sourcePaths: [externalNotesPath, externalFolderPath],
        targetParentPath: assetsDir
      })
      const importedNotesPath = join(assetsDir, 'notes.md')
      const importedPlotPath = join(assetsDir, 'figures', 'plot.json')
      const importedEmptyFolderPath = join(assetsDir, 'figures', 'empty')
      expect(imported?.filePaths).toEqual(expect.arrayContaining([
        importedNotesPath,
        importedPlotPath
      ]))
      await expect(service.readWorkspaceTextFile({ rootPath: dir, path: importedNotesPath }))
        .resolves.toEqual({ path: importedNotesPath, contents: '# Notes\n' })
      await expect(service.readWorkspaceTextFile({ rootPath: dir, path: importedPlotPath }))
        .resolves.toEqual({ path: importedPlotPath, contents: '{"x":1}\n' })
      expect(imported?.folders).toEqual(expect.arrayContaining([
        assetsDir,
        join(assetsDir, 'figures'),
        importedEmptyFolderPath
      ]))
      await expect(readFile(externalNotesPath, 'utf8')).resolves.toBe('# Notes\n')

      await writeFile(importedNotesPath, 'keep me\n', 'utf8')
      await expect(service.importWorkspaceEntries({
        rootPath: dir,
        currentMainFilePath: movedMainFilePath,
        sourcePaths: [externalNotesPath],
        targetParentPath: assetsDir
      })).resolves.toBeNull()
      await expect(readFile(importedNotesPath, 'utf8')).resolves.toBe('keep me\n')
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(externalDir, { recursive: true, force: true })
    }
  })

  test('restores Document file navigation preferences when reopening a workspace recent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-recent-workspace-policy-'))
    const workspacePath = join(dir, 'paper')
    const mainFilePath = join(workspacePath, 'main.typ')
    const templateFilePath = join(workspacePath, 'template.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 100
    })

    try {
      await mkdir(workspacePath, { recursive: true })
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(templateFilePath, '#let background = [Background]\n', 'utf8')

      await expect(service.openRecentEntry({
        kind: 'workspace',
        rootPath: workspacePath,
        mainFilePath,
        documentFileNavigationPolicy: {
          focusFilePath: mainFilePath,
          visibilityOverrides: { [templateFilePath]: 'visible' }
        },
        label: 'paper',
        updatedAt: 20
      })).resolves.toMatchObject({
        workspace: {
          rootPath: workspacePath,
          mainFilePath,
          documentFileNavigationPolicy: {
            focusFilePath: mainFilePath,
            visibilityOverrides: { [templateFilePath]: 'visible' }
          }
        },
        recentEntry: {
          documentFileNavigationPolicy: {
            focusFilePath: mainFilePath,
            visibilityOverrides: { [templateFilePath]: 'visible' }
          }
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('opens a recent untitled draft from its isolated draft directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-recent-draft-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath,
      now: () => 100
    })

    try {
      await mkdir(join(draftsDirPath, draftId), { recursive: true })
      await writeFile(join(draftsDirPath, draftId, 'main.typ'), '= Draft\n', 'utf8')
      await writeFile(
        join(draftsDirPath, draftId, 'metadata.json'),
        JSON.stringify(
          {
            version: 1,
            kind: 'untitled',
            rootPath: draftRootPath,
            mainFilePath: draftMainFilePath,
            label: 'Untitled',
            title: null,
            updatedAt: 20
          },
          null,
          2
        ),
        'utf8'
      )

      await expect(
        service.openRecentEntry({
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: 'Untitled',
          updatedAt: 20
        })
      ).resolves.toEqual({
        workspace: {
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          activeSourceFilePath: draftMainFilePath,
          files: {
            [draftMainFilePath]: { path: draftMainFilePath, contents: '= Draft\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: 'Untitled',
          contentSummary: 'Draft',
          updatedAt: 100
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('keeps a custom draft title in metadata without using the storage id as UI title', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-title-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })
    const titledSession: PersistedWorkspaceSession = {
      ...sessionFixture,
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          label: '论文草稿',
          updatedAt: 123
        }
      ]
    }

    try {
      await service.saveSession(titledSession)

      const metadata = await readFile(join(draftsDirPath, draftId, 'metadata.json'), 'utf8')
      expect(metadata).toContain('"label": "论文草稿"')
      expect(metadata).toContain('"title": "论文草稿"')
      await expect(service.loadSession()).resolves.toEqual(titledSession)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('deletes only Tylina draft data for draft recent entries', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-delete-draft-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const deleteAppWorkspaceData = vi.fn().mockResolvedValue(undefined)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath,
      deleteAppWorkspaceData
    })

    try {
      await service.saveSession(sessionFixture)

      await service.deleteRecentEntry(sessionFixture.recentEntries[0])

      await expect(readFile(join(draftsDirPath, draftId, 'main.typ'), 'utf8')).rejects.toMatchObject({
        code: 'ENOENT'
      })
      expect(deleteAppWorkspaceData).toHaveBeenCalledWith(draftRootPath)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('removing a file or workspace recent entry never deletes the user file or folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-delete-nondraft-'))
    const filePath = join(dir, 'scratch.typ')
    const folderPath = join(dir, 'project')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await writeFile(filePath, '= Scratch\n', 'utf8')
      await mkdir(folderPath, { recursive: true })
      await writeFile(join(folderPath, 'main.typ'), '= Main\n', 'utf8')

      await service.deleteRecentEntry({
        kind: 'file',
        rootPath: filePath,
        mainFilePath: filePath,
        label: 'scratch.typ',
        updatedAt: 1
      })
      await service.deleteRecentEntry({
        kind: 'workspace',
        rootPath: folderPath,
        mainFilePath: join(folderPath, 'main.typ'),
        label: 'project',
        updatedAt: 1
      })

      await expect(readFile(filePath, 'utf8')).resolves.toBe('= Scratch\n')
      await expect(readFile(join(folderPath, 'main.typ'), 'utf8')).resolves.toBe('= Main\n')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('refreshes an open workspace folder after files are created on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-refresh-workspace-'))
    const mainFilePath = join(dir, 'main.typ')
    const exportedPdfPath = join(dir, 'main.pdf')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(exportedPdfPath, '%PDF fixture', 'utf8')

      await expect(
        service.refreshWorkspaceFolder({
          rootPath: dir,
          currentMainFilePath: mainFilePath
        })
      ).resolves.toMatchObject({
        rootPath: dir,
        mainFilePath,
        resources: {
          [exportedPdfPath]: {
            path: exportedPdfPath,
            kind: 'other'
          }
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('notifies the renderer when a watched workspace folder changes on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-watch-workspace-'))
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })
    let resolveChange: ((rootPath: string) => void) | null = null
    const changed = new Promise<string>((resolve) => {
      resolveChange = resolve
    })

    try {
      await service.watchWorkspaceFolder(dir, (event) => resolveChange?.(event.rootPath))
      await new Promise((resolve) => setTimeout(resolve, 50))
      await writeFile(join(dir, 'main.pdf'), '%PDF fixture', 'utf8')

      await expect(
        Promise.race([
          changed,
          new Promise<string>((_resolve, reject) => {
            setTimeout(() => reject(new Error('workspace watcher timed out')), 5_000)
          })
        ])
      ).resolves.toBe(dir)
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('delegates file info and default-open actions to the host shell', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-workspace-shell-'))
    const path = join(dir, 'main.typ')
    const showPathInfo = vi.fn(async () => undefined)
    const openPath = vi.fn(async () => undefined)
    const copyText = vi.fn(async () => undefined)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      showPathInfo,
      openPath,
      copyText
    })

    await service.showWorkspacePathInfo(path)
    await service.openWorkspacePath(path)
    await service.copyWorkspaceText('main.typ')

    expect(showPathInfo).toHaveBeenCalledWith(path)
    expect(openPath).toHaveBeenCalledWith(path)
    expect(copyText).toHaveBeenCalledWith('main.typ')
  })

  test('renames Draft labels and moves standalone files or workspace folders on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-rename-recent-'))
    const filePath = join(dir, 'chapter.typ')
    const workspacePath = join(dir, 'paper')
    const workspaceMainFilePath = join(workspacePath, 'main.typ')
    const moveAppWorkspaceData = vi.fn().mockResolvedValue(undefined)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 123,
      moveAppWorkspaceData
    })

    try {
      await writeFile(filePath, '= Chapter\n', 'utf8')
      await mkdir(workspacePath)
      await writeFile(workspaceMainFilePath, '= Paper\n', 'utf8')

      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'untitled',
            rootPath: draftRootPath,
            mainFilePath: draftMainFilePath,
            label: 'Untitled',
            updatedAt: 1
          },
          name: 'Research notes'
        })
      ).resolves.toMatchObject({
        entry: { kind: 'untitled', label: 'Research notes', updatedAt: 123 },
        pathMove: null
      })

      const renamedFilePath = join(dir, 'chapter-two.typ')
      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'file',
            rootPath: filePath,
            mainFilePath: filePath,
            label: 'chapter.typ',
            updatedAt: 1
          },
          name: 'chapter-two'
        })
      ).resolves.toMatchObject({
        entry: {
          kind: 'file',
          rootPath: renamedFilePath,
          mainFilePath: renamedFilePath,
          label: 'chapter-two.typ'
        },
        pathMove: { fromPath: filePath, toPath: renamedFilePath }
      })
      await expect(readFile(renamedFilePath, 'utf8')).resolves.toBe('= Chapter\n')
      expect(moveAppWorkspaceData).toHaveBeenCalledWith(filePath, renamedFilePath)

      const renamedWorkspacePath = join(dir, 'thesis')
      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'workspace',
            rootPath: workspacePath,
            mainFilePath: workspaceMainFilePath,
            label: 'paper',
            updatedAt: 1
          },
          name: 'thesis'
        })
      ).resolves.toMatchObject({
        entry: {
          kind: 'workspace',
          rootPath: renamedWorkspacePath,
          mainFilePath: join(renamedWorkspacePath, 'main.typ'),
          label: 'thesis'
        },
        pathMove: { fromPath: workspacePath, toPath: renamedWorkspacePath }
      })
      await expect(readFile(join(renamedWorkspacePath, 'main.typ'), 'utf8')).resolves.toBe(
        '= Paper\n'
      )
      expect(moveAppWorkspaceData).toHaveBeenCalledWith(workspacePath, renamedWorkspacePath)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
