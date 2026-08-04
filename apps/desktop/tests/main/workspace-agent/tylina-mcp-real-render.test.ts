import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test, vi } from 'vitest'

import {
  createDocumentIntelligenceService
} from '../../../src/main/document-intelligence/service'
import {
  createTylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))

test('reads compiled semantic targets from a materialized included source', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-real-targets-'))
  const mainFilePath = join(rootPath, 'main.typ')
  const chapterPath = join(rootPath, 'chapter.typ')
  await writeFile(mainFilePath, '#include "chapter.typ"\n', 'utf8')
  await writeFile(
    chapterPath,
    '= Results\n\n#figure(\n  table(columns: 2, [A], [B]),\n' +
      '  caption: [Measured values],\n)\n',
    'utf8'
  )
  const service = createTylinaMcpToolService({
    rootPath,
    mainFilePath,
    intelligence: createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  try {
    const result = await service.semanticTargets({
      file: 'chapter.typ',
      kinds: ['heading', 'figure', 'table']
    })

    expect(result).toMatchObject({
      valid: true,
      mainFile: 'main.typ',
      sourceFile: 'chapter.typ',
      scope: 'source-file',
      targetCount: 3,
      targets: [
        {
          kind: 'heading',
          heading: { level: 1, title: 'Results' }
        },
        { kind: 'figure' },
        { kind: 'table' }
      ]
    })
    if (!result.valid) throw new Error(result.error)
    expect(result.targets.every(
      (target) => target.location.file === 'chapter.typ'
    )).toBe(true)
  } finally {
    service.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)

test('compiles a candidate before asking Tylina to change the main file', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-real-main-'))
  const mainFilePath = join(rootPath, 'main.typ')
  await writeFile(mainFilePath, '= Main\n', 'utf8')
  await writeFile(join(rootPath, 'slides.typ'), '= Slides\n', 'utf8')
  await writeFile(join(rootPath, 'broken.typ'), '#unknown-function(', 'utf8')
  const setMainFile = vi.fn(async () => ({
    kind: 'set-main-file' as const,
    previousMainFile: 'main.typ',
    mainFile: 'slides.typ'
  }))
  const service = createTylinaMcpToolService({
    rootPath,
    mainFilePath,
    appControl: {
      getCurrentMainFile: vi.fn(async () => ({
        kind: 'get-current-main-file' as const,
        mainFile: 'main.typ'
      })),
      setMainFile,
      exportDocument: vi.fn(),
      toolRuntime: vi.fn()
    },
    intelligence: createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  try {
    await expect(service.setMainFile({ file: 'slides.typ' })).resolves.toEqual({
      valid: true,
      previousMainFile: 'main.typ',
      mainFile: 'slides.typ'
    })
    await expect(service.setMainFile({ file: 'broken.typ' }))
      .rejects.toThrow()
    expect(setMainFile).toHaveBeenCalledOnce()
  } finally {
    service.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)

test('reads the latest persisted source outline through the real provider', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-real-outline-'))
  const mainFilePath = join(rootPath, 'main.typ')
  await writeFile(mainFilePath, '= Introduction\n\n=== Method\n', 'utf8')
  const service = createTylinaMcpToolService({
    rootPath,
    mainFilePath,
    intelligence: createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  try {
    await expect(service.documentOutline()).resolves.toMatchObject({
      valid: true,
      mainFile: 'main.typ',
      scope: 'main-file',
      headingCount: 2,
      headings: [
        {
          level: 1,
          title: 'Introduction',
          location: {
            file: 'main.typ',
            start: { line: 1, column: 1 }
          }
        },
        {
          level: 3,
          title: 'Method',
          location: {
            file: 'main.typ',
            start: { line: 3, column: 1 }
          }
        }
      ]
    })

    await writeFile(mainFilePath, '== Revised section\n', 'utf8')
    await expect(service.documentOutline()).resolves.toMatchObject({
      valid: true,
      headingCount: 1,
      headings: [{
        level: 2,
        title: 'Revised section'
      }]
    })
  } finally {
    service.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)

test('renders the latest persisted dependency instead of a cached sidecar snapshot', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-real-render-'))
  const mainFilePath = join(rootPath, 'main.typ')
  const dependencyPath = join(rootPath, 'dependency.typ')
  await writeFile(
    mainFilePath,
      '#import "dependency.typ": value\n' +
      '#set page(width: 144pt, height: 72pt, margin: 8pt)\n' +
      '#value\n#pagebreak()\nStable second page.\n',
    'utf8'
  )
  await writeFile(dependencyPath, '#let value = [Before]\n', 'utf8')
  const service = createTylinaMcpToolService({
    rootPath,
    mainFilePath,
    intelligence: createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  try {
    const before = await service.renderPage({ page: 1, ppi: 72 })
    expect(before).toMatchObject({
      valid: true,
      page: 1,
      ppi: 72,
      imageSizePixels: { width: 144, height: 72 }
    })
    const overviewBefore = await service.renderOverview({
      startPage: 1,
      pageCount: 6,
      ppi: 48
    })
    expect(overviewBefore).toMatchObject({
      valid: true,
      totalPageCount: 2,
      returnedPageCount: 2,
      ppi: 48
    })
    await writeFile(
      dependencyPath,
      '#let value = [After dependency rewrite]\n',
      'utf8'
    )
    const after = await service.renderPage({ page: 1, ppi: 72 })

    expect(after.valid).toBe(true)
    if (!before.valid || !after.valid) return
    expect(after.mainFileSha256).toBe(before.mainFileSha256)
    expect(after.imageSha256).not.toBe(before.imageSha256)
    const overviewAfter = await service.renderOverview({
      startPage: 1,
      pageCount: 6,
      ppi: 48
    })
    if (!overviewBefore.valid || !overviewAfter.valid) return
    expect(overviewAfter.pages[0].imageSha256)
      .not.toBe(overviewBefore.pages[0].imageSha256)
    expect(overviewAfter.pages[1].imageSha256)
      .toBe(overviewBefore.pages[1].imageSha256)
  } finally {
    service.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)
