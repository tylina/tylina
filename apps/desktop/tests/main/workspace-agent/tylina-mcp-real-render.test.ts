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

test('renders the latest persisted dependency instead of a cached sidecar snapshot', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-real-render-'))
  const mainFilePath = join(rootPath, 'main.typ')
  const dependencyPath = join(rootPath, 'dependency.typ')
  await writeFile(
    mainFilePath,
    '#import "dependency.typ": value\n' +
      '#set page(width: 144pt, height: 72pt, margin: 8pt)\n' +
      '#value\n',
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
  } finally {
    service.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)
