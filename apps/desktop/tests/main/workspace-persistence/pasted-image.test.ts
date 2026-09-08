import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])

describe('pasted workspace images', () => {
  test('prepares image bytes and a source-relative portable path without publishing', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-pasted-image-'))
    const sourceFilePath = join(rootPath, 'chapters', 'intro.typ')
    const service = createService(rootPath)
    await mkdir(join(rootPath, 'chapters'), { recursive: true })
    await writeFile(sourceFilePath, '= Intro\n', 'utf8')

    try {
      const result = await service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath,
        mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64'),
        suggestedName: 'diagram.jpeg'
      })

      expect(basename(result.resource.path)).toMatch(/^diagram-[0-9a-f-]+\.png$/)
      expect(result.relativePath).toBe(`../assets/${basename(result.resource.path)}`)
      expect(result.resource).toEqual({
        path: join(rootPath, 'assets', basename(result.resource.path)),
        kind: 'image',
        contentsBase64: pngBytes.toString('base64')
      })
      await expect(readFile(result.resource.path)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      service.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('allocates a collision-free name without overwriting an existing asset', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-pasted-image-collision-'))
    const sourceFilePath = join(rootPath, 'main.typ')
    const assetsPath = join(rootPath, 'assets')
    const service = createService(rootPath)
    await mkdir(assetsPath)
    await writeFile(sourceFilePath, '= Main\n', 'utf8')
    await writeFile(join(assetsPath, 'image.png'), 'existing', 'utf8')

    try {
      const result = await service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath,
        mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64')
      })

      expect(result.resource.path).not.toBe(join(assetsPath, 'image.png'))
      await expect(readFile(result.resource.path)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(readFile(join(assetsPath, 'image.png'), 'utf8')).resolves.toBe('existing')
    } finally {
      service.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('prepares virtual Draft resource paths without creating app-data assets', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-pasted-draft-image-'))
    const rootPath = '/drafts/paste-fixture'
    const sourceFilePath = `${rootPath}/sections/intro.typ`
    const draftsDirPath = join(dir, 'drafts')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'settings.json'),
      recentFilePath: join(dir, 'recent.json'),
      draftsDirPath
    })

    try {
      const result = await service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath,
        mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64')
      })

      expect(result.relativePath).toBe(`../assets/${basename(result.resource.path)}`)
      expect(result.resource.path).toBe(`${rootPath}/assets/${basename(result.resource.path)}`)
      await expect(
        readFile(join(draftsDirPath, 'paste-fixture', 'assets', basename(result.resource.path)))
      ).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('rejects non-canonical separators in a Draft source path', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-pasted-draft-path-'))
    const rootPath = '/drafts/paste-fixture'
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'settings.json'),
      recentFilePath: join(dir, 'recent.json'),
      draftsDirPath: join(dir, 'drafts')
    })

    try {
      await expect(service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath: `${rootPath}\\sections\\intro.typ`,
        mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64')
      })).rejects.toThrow('outside the workspace')
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('prepares independent concurrent resources without reserving files on disk', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-concurrent-paste-'))
    const service = createService(rootPath)
    try {
      const request = { rootPath, sourceFilePath: join(rootPath, 'main.typ'), mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64') }
      const results = await Promise.all([service.preparePastedWorkspaceImage(request), service.preparePastedWorkspaceImage(request)])
      expect(results[0].resource.path).not.toBe(results[1].resource.path)
      for (const result of results) await expect(readFile(result.resource.path)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally { service.dispose(); await rm(rootPath, { recursive: true, force: true }) }
  })

  test('rejects unsupported or malformed clipboard image payloads', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-invalid-pasted-image-'))
    const sourceFilePath = join(rootPath, 'main.typ')
    const service = createService(rootPath)
    await writeFile(sourceFilePath, '= Main\n', 'utf8')

    try {
      await expect(service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath,
        mimeType: 'image/tiff',
        contentsBase64: pngBytes.toString('base64')
      })).rejects.toThrow('Unsupported clipboard image type')
      await expect(service.preparePastedWorkspaceImage({
        rootPath,
        sourceFilePath,
        mimeType: 'image/png',
        contentsBase64: 'not base64'
      })).rejects.toThrow('not valid base64')
    } finally {
      service.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  })
})

function createService(rootPath: string) {
  return createWorkspacePersistenceService({
    settingsFilePath: join(rootPath, '.tylina', 'settings.json'),
    recentFilePath: join(rootPath, '.tylina', 'recent.json'),
    draftsDirPath: join(rootPath, '.tylina', 'drafts')
  })
}
