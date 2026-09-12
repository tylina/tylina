import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createWorkspaceGitAccess } from '../../../src/main/workspace-git-access'
import type { WorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import type {
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession
} from '@tylina/editor-host/workspace-persistence'

const temporaryRoots: string[] = []
afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

describe('workspace Git access', () => {
  test('authorizes only a successful filesystem workspace open and resolves a real directory', async () => {
    const rootPath = await createWorkspace()
    const openWorkspaceFolder = vi.fn().mockResolvedValue(openResult(rootPath, 'workspace'))
    const access = createWorkspaceGitAccess({ openWorkspaceFolder } as unknown as WorkspacePersistenceService)

    expect(await access.resolveRoot(rootPath)).toBeNull()
    await access.service.openWorkspaceFolder()

    expect(await access.resolveRoot(rootPath)).toEqual({
      workspaceRootPath: rootPath,
      realRootPath: await realpath(rootPath)
    })
    expect(await access.resolveRoot(join(rootPath, '..'))).toBeNull()
  })

  test('a cancelled open preserves authorization; a successful file open clears it', async () => {
    const rootPath = await createWorkspace()
    const openWorkspaceFolder = vi.fn().mockResolvedValueOnce(openResult(rootPath, 'workspace'))
      .mockResolvedValueOnce(null)
    const openTypstFile = vi.fn().mockResolvedValue(openResult(rootPath, 'file'))
    const access = createWorkspaceGitAccess({ openWorkspaceFolder, openTypstFile } as unknown as WorkspacePersistenceService)

    await access.service.openWorkspaceFolder()
    await access.service.openWorkspaceFolder()
    expect(await access.resolveRoot(rootPath)).not.toBeNull()

    await access.service.openTypstFile()
    expect(await access.resolveRoot(rootPath)).toBeNull()
  })

  test('loads authorization only when session current entry, recent entry, and workspace agree', async () => {
    const rootPath = await createWorkspace()
    const validSession: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 1,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: rootPath,
      currentRecentEntryKind: 'workspace',
      activeSourceFilePath: null,
      mode: 'split',
      workspaces: [workspace(rootPath)],
      recentEntries: [recentEntry(rootPath, 'workspace')]
    }
    const loadSession = vi.fn().mockResolvedValue(validSession)
    const access = createWorkspaceGitAccess({ loadSession } as unknown as WorkspacePersistenceService)

    await access.service.loadSession()
    expect(await access.resolveRoot(rootPath)).not.toBeNull()

    loadSession.mockResolvedValue({ ...validSession, currentRecentEntryKind: 'file' })
    await access.service.loadSession()
    expect(await access.resolveRoot(rootPath)).toBeNull()
  })

  test('derives old sessions only from a unique matching workspace recent entry', async () => {
    const rootPath = await createWorkspace()
    const legacySession = {
      version: 1,
      updatedAt: 1,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: rootPath,
      activeSourceFilePath: null,
      mode: 'split',
      workspaces: [workspace(rootPath)],
      recentEntries: [recentEntry(rootPath, 'workspace')]
    } as PersistedWorkspaceSession
    const loadSession = vi.fn().mockResolvedValue(legacySession)
    const access = createWorkspaceGitAccess({ loadSession } as unknown as WorkspacePersistenceService)

    await access.service.loadSession()
    expect(await access.resolveRoot(rootPath)).not.toBeNull()

    loadSession.mockResolvedValue({
      ...legacySession,
      recentEntries: [recentEntry(rootPath, 'workspace'), recentEntry(rootPath, 'file')]
    })
    await access.service.loadSession()
    expect(await access.resolveRoot(rootPath)).toBeNull()
  })

  test('waits for an in-flight Git mutation before a successful workspace switch', async () => {
    const firstRoot = await createWorkspace()
    const secondRoot = await createWorkspace()
    let finishMutation!: () => void
    let mutationStarted!: () => void
    const started = new Promise<void>((resolveStarted) => { mutationStarted = resolveStarted })
    const pendingMutation = new Promise<void>((resolveMutation) => { finishMutation = resolveMutation })
    const openWorkspaceFolder = vi.fn()
      .mockResolvedValueOnce(openResult(firstRoot, 'workspace'))
      .mockResolvedValueOnce(openResult(secondRoot, 'workspace'))
    const access = createWorkspaceGitAccess({ openWorkspaceFolder } as unknown as WorkspacePersistenceService)

    await access.service.openWorkspaceFolder()
    const root = await access.resolveRoot(firstRoot)
    expect(root).not.toBeNull()
    const operation = access.runMutation(root!, async () => {
      mutationStarted()
      await pendingMutation
    })
    await started
    const switching = access.service.openWorkspaceFolder()
    await Promise.resolve()
    expect(openWorkspaceFolder).toHaveBeenCalledTimes(1)
    finishMutation()
    await Promise.all([operation, switching])

    expect(openWorkspaceFolder).toHaveBeenCalledTimes(2)
    expect(await access.resolveRoot(firstRoot)).toBeNull()
    expect(await access.resolveRoot(secondRoot)).not.toBeNull()
  })

  test('does not admit memory workspaces and does not authorize from saveSession', async () => {
    const rootPath = await createWorkspace()
    const openWorkspaceFolder = vi.fn().mockResolvedValue({
      ...openResult(rootPath, 'workspace'),
      workspace: { ...workspace(rootPath), rootAccess: 'memory' }
    })
    const saveSession = vi.fn().mockResolvedValue({ status: 'metadata-only' })
    const access = createWorkspaceGitAccess({ openWorkspaceFolder, saveSession } as unknown as WorkspacePersistenceService)

    await access.service.saveSession({} as never)
    expect(await access.resolveRoot(rootPath)).toBeNull()
    await access.service.openWorkspaceFolder()
    expect(await access.resolveRoot(rootPath)).toBeNull()
  })
})

async function createWorkspace(): Promise<string> {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-workspace-git-'))
  temporaryRoots.push(rootPath)
  await mkdir(join(rootPath, 'nested'))
  return rootPath
}

function openResult(rootPath: string, kind: 'workspace' | 'file'): PersistedWorkspaceOpenResult {
  return { workspace: workspace(rootPath), recentEntry: recentEntry(rootPath, kind) }
}

function workspace(rootPath: string): PersistedWorkspaceRecord {
  return {
    rootPath,
    mainFilePath: null,
    rootAccess: 'filesystem',
    activeSourceFilePath: null,
    files: {},
    resources: {}
  }
}

function recentEntry(rootPath: string, kind: 'workspace' | 'file') {
  return {
    kind,
    rootPath,
    mainFilePath: null,
    label: 'Workspace',
    updatedAt: 1
  } as const
}
