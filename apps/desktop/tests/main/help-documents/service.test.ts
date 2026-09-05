import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import {
  HELP_DOCUMENTS,
  HELP_EXTERNAL_URLS,
  type HelpDocumentId
} from '@tylina/editor-host/help-documents'
import {
  createHelpDocumentOpenResult,
  resolveHelpDocumentsRootPath
} from '../../../src/main/help-documents/service'

describe('help document service', () => {
  test('opens the requested document as main inside the complete bundled help workspace', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-help-documents-'))
    const rootPath = join(dir, 'help', 'en')

    try {
      await mkdir(rootPath, { recursive: true })
      await Promise.all(
        HELP_DOCUMENTS.map((document) =>
          writeFile(
            join(rootPath, document.fileName),
            `= ${document.id}\n\nBundled help.\n`,
            'utf8'
          )
        )
      )

      const result = await createHelpDocumentOpenResult({
        rootPath,
        documentId: 'typst-reference',
        workspaceLabel: 'Tylina Help',
        now: () => 77
      })
      const mainFilePath = join(rootPath, '02-typst-reference.typ')

      expect(result).toMatchObject({
        workspace: {
          rootPath,
          mainFilePath,
          activeSourceFilePath: mainFilePath
        },
        recentEntry: {
          kind: 'workspace',
          rootPath,
          mainFilePath,
          label: 'Tylina Help',
          updatedAt: 77
        }
      })
      expect(result?.workspace.filePaths).toHaveLength(HELP_DOCUMENTS.length)
      expect(Object.keys(result?.workspace.files ?? {})).toEqual([mainFilePath])
      expect(result?.workspace.files[mainFilePath]?.contents).toContain('typst-reference')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('rejects a catalog document whose bundled source is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-help-document-missing-'))

    try {
      await expect(createHelpDocumentOpenResult({
        rootPath: dir,
        documentId: 'quick-start',
        workspaceLabel: 'Tylina Help'
      })).resolves.toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('resolves locale-specific development and packaged resource roots', () => {
    expect(resolveHelpDocumentsRootPath({
      isPackaged: false,
      appPath: join('repo', 'apps', 'desktop'),
      resourcesPath: join('Tylina.app', 'Contents', 'Resources'),
      locale: 'en'
    })).toBe(join('repo', 'apps', 'desktop', 'resources', 'help', 'en'))

    expect(resolveHelpDocumentsRootPath({
      isPackaged: true,
      appPath: join('Tylina.app', 'Contents', 'Resources', 'app.asar'),
      resourcesPath: join('Tylina.app', 'Contents', 'Resources'),
      locale: 'zh-CN'
    })).toBe(join('Tylina.app', 'Contents', 'Resources', 'help', 'zh-CN'))
  })

  test('lists only catalog-backed document ids', () => {
    const ids = HELP_DOCUMENTS.map((document) => document.id)
    expect(ids).toEqual([
      'whats-new',
      'quick-start',
      'typst-reference',
      'workspaces-and-files',
      'images-and-resources',
      'visual-tools',
      'more-topics',
      'credits',
      'change-log',
      'privacy-policy'
    ] satisfies HelpDocumentId[])
  })

  test('keeps website and feedback destinations fixed to official project pages', () => {
    expect(HELP_EXTERNAL_URLS).toEqual({
      website: 'https://tylina.github.io/',
      feedback: 'https://github.com/tylina/tylina-issues',
      acpSetup: 'https://tylina.github.io/docs/acp/'
    })
  })

  test.each(['en', 'zh-CN'])('ships detailed linked credits for %s', async (locale) => {
    const source = await readFile(
      new URL(`../../../resources/help/${locale}/07-credits.typ`, import.meta.url),
      'utf8'
    )

    expect(source).toContain('MIT')
    expect(source).toContain('Apache-2.0')
    expect(source).toContain('https://github.com/typst/typst')
    expect(source).toContain('https://github.com/Myriad-Dreamin/tinymist')
    expect(source).toContain('https://github.com/microsoft/monaco-editor')
    expect(source).toContain('https://github.com/varkor/quiver')
    expect(source.match(/#link\(/g)?.length ?? 0).toBeGreaterThanOrEqual(30)
  })
})
