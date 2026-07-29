import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'vitest'

import {
  createDocumentIntelligenceService
} from '../../../src/main/document-intelligence/service'
import {
  createTylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))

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
