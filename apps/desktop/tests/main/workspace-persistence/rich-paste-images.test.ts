import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import { RichPasteImageFetchError } from '../../../src/main/workspace-persistence/rich-paste-image-fetcher'

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])

describe('rich paste image imports', () => {
  test('writes successful images and skips individual failures', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-rich-paste-images-'))
    const sourceFilePath = join(rootPath, 'chapters', 'intro.typ')
    await mkdir(join(rootPath, 'chapters'), { recursive: true })
    await writeFile(sourceFilePath, '= Intro\n', 'utf8')
    const fetchRichPasteImage = vi.fn(async (url: string) => {
      if (url.includes('missing')) {
        throw new RichPasteImageFetchError('download-failed', 'fixture failure')
      }
      return {
        mimeType: 'image/png',
        contentsBase64: pngBytes.toString('base64'),
        suggestedName: 'diagram.png',
        byteLength: pngBytes.length
      }
    })
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(rootPath, '.tylina', 'settings.json'),
      recentFilePath: join(rootPath, '.tylina', 'recent.json'),
      draftsDirPath: join(rootPath, '.tylina', 'drafts'),
      fetchRichPasteImage
    })

    try {
      const result = await service.importRichPasteImages({
        rootPath,
        sourceFilePath,
        images: [
          { id: 0, url: 'https://example.com/diagram.png' },
          { id: 1, url: 'https://example.com/missing.png' }
        ]
      })

      expect(result.images[0]).toMatchObject({
        id: 0,
        status: 'prepared',
        relativePath: expect.stringMatching(/^\.\.\/assets\/diagram-[0-9a-f-]+\.png$/)
      })
      expect(result.images[1]).toEqual({
        id: 1,
        status: 'skipped',
        reason: 'download-failed'
      })
      await expect(readFile(join(rootPath, 'assets', 'diagram.png'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      service.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  })
})
