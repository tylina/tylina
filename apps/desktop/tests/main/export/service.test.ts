import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { createExportFileService } from '../../../src/main/export/service'

describe('export file service', () => {
  test('rejects duplicate page names before writing any output', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const service = createExportFileService({ draftsDirPath: join(rootPath, 'drafts') })
    await expect(service.writeResult({ workspaceRootPath: rootPath, mainFilePath: join(rootPath, 'main.typ'),
      format: 'svg', pageNumberTemplate: 'all-pages', response: { totalPages: 2, items: [
        { page: 0, path: null, data: btoa('first') }, { page: 1, path: null, data: btoa('second') }
      ] }, destination: null, reveal: false })).rejects.toThrow('filenames must be unique')
    expect(await readdir(rootPath)).toEqual([])
  })
  test('preserves dots in page filenames so different pages cannot overwrite each other', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const service = createExportFileService({ draftsDirPath: join(rootPath, 'drafts') })
    const result = await service.writeResult({ workspaceRootPath: rootPath, mainFilePath: join(rootPath, 'Chapter 1.1.typ'),
      format: 'svg', response: { totalPages: 2, items: [
        { page: 0, path: null, data: btoa('first') }, { page: 1, path: null, data: btoa('second') }
      ] }, destination: null, reveal: false })
    expect(result.paths).toEqual([join(rootPath, 'Chapter 1.1-1.svg'), join(rootPath, 'Chapter 1.1-2.svg')])
    expect(await Promise.all(result.paths.map((path) => readFile(path, 'utf8')))).toEqual(['first', 'second'])
  })
  test('writes quick PDF beside a real main file and reveals it', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const revealPath = vi.fn()
    const service = createExportFileService({
      draftsDirPath: join(rootPath, 'drafts'),
      revealPath
    })

    const result = await service.writeResult({
      workspaceRootPath: rootPath,
      mainFilePath: join(rootPath, 'paper.typ'),
      format: 'pdf',
      response: {
        path: null,
        data: Buffer.from('%PDF-1.7\n').toString('base64')
      },
      destination: null,
      reveal: true
    })

    expect(result.paths).toEqual([join(rootPath, 'paper.pdf')])
    expect(await readFile(result.paths[0], 'utf8')).toBe('%PDF-1.7\n')
    expect(revealPath).toHaveBeenCalledWith(result.paths[0])
  })

  test('writes decoded single-file artifacts without a renderer base64 copy', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const service = createExportFileService({ draftsDirPath: join(rootPath, 'drafts') })
    const result = await service.writeResult({
      workspaceRootPath: rootPath,
      mainFilePath: join(rootPath, 'slides.typ'),
      format: 'pptx-editable',
      extension: 'pptx',
      response: { path: null, data: null },
      dataBytes: new TextEncoder().encode('PK presentation'),
      destination: null,
      reveal: false
    })
    expect(await readFile(result.paths[0], 'utf8')).toBe('PK presentation')
  })

  test('maps a virtual draft to its persisted application directory', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const draftsDirPath = join(rootPath, 'drafts')
    const service = createExportFileService({ draftsDirPath })

    const result = await service.writeResult({
      workspaceRootPath: '/drafts/20260710-120000',
      mainFilePath: '/drafts/20260710-120000/main.typ',
      format: 'pdf',
      response: {
        path: null,
        data: Buffer.from('%PDF-draft\n').toString('base64')
      },
      destination: null,
      reveal: false
    })

    expect(result.paths).toEqual([
      join(draftsDirPath, '20260710-120000', 'main.pdf')
    ])
    expect(await readFile(result.paths[0], 'utf8')).toBe('%PDF-draft\n')
  })

  test('resolves every draft workspace path to its real Tinymist storage path', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const draftsDirPath = join(rootPath, 'drafts')
    const service = createExportFileService({ draftsDirPath })
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260710-130000',
      mainFilePath: '/drafts/20260710-130000/main.typ',
      files: {
        '/drafts/20260710-130000/main.typ': '#image("image.png")',
        '/drafts/20260710-130000/chapter.typ': '= Chapter'
      },
      resources: {
        '/drafts/20260710-130000/image.png': {
          path: '/drafts/20260710-130000/image.png',
          kind: 'image',
          contentsBase64: 'AA=='
        }
      }
    })

    const resolved = await service.resolveWorkspace({ workspace })
    const storageRoot = join(draftsDirPath, '20260710-130000')

    expect(resolved.rootPath).toBe(storageRoot)
    expect(resolved.mainFilePath).toBe(join(storageRoot, 'main.typ'))
    expect(Object.keys(resolved.files)).toEqual([
      join(storageRoot, 'main.typ'),
      join(storageRoot, 'chapter.typ')
    ])
    expect(Object.keys(resolved.resources)).toEqual([join(storageRoot, 'image.png')])
    expect(resolved.files[join(storageRoot, 'chapter.typ')]?.contents).toBe('= Chapter')
  })

  test('writes paged exports with stable Tinymist-style page templates', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-export-'))
    const outputDirectory = join(rootPath, 'slides')
    const service = createExportFileService({ draftsDirPath: join(rootPath, 'drafts') })

    const result = await service.writeResult({
      workspaceRootPath: rootPath,
      mainFilePath: join(rootPath, 'deck.typ'),
      format: 'png',
      response: {
        totalPages: 12,
        items: [
          { page: 0, path: null, data: Buffer.from('page-1').toString('base64') },
          { page: 1, path: null, data: Buffer.from('page-2').toString('base64') }
        ]
      },
      destination: { kind: 'directory', path: outputDirectory },
      pageNumberTemplate: 'slide-{0p}',
      reveal: false
    })

    expect(result.paths).toEqual([
      join(outputDirectory, 'slide-01.png'),
      join(outputDirectory, 'slide-02.png')
    ])
    expect(await readFile(result.paths[1], 'utf8')).toBe('page-2')
  })
})
