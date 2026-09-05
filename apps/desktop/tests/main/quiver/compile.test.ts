import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { createDocumentIntelligenceService } from '../../../src/main/document-intelligence/service'
import { createQuiverInsertionSource } from '../../../../../packages/editor/src/quiver/model'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))
const cachedFletcherPackagePaths = [
  join(homedir(), 'Library/Caches/typst/packages/preview/fletcher/0.5.8/typst.toml'),
  join(homedir(), '.cache/typst/packages/preview/fletcher/0.5.8/typst.toml'),
  ...(process.env.LOCALAPPDATA
    ? [join(
        process.env.LOCALAPPDATA,
        'typst',
        'packages',
        'preview',
        'fletcher',
        '0.5.8',
        'typst.toml'
      )]
    : [])
]
const cachedFletcherPackage = cachedFletcherPackagePaths.some(existsSync)

describe('Quiver real Typst boundary', () => {
  test.skipIf(!cachedFletcherPackage)(
    'compiles the exact self-contained Fletcher insertion with the real sidecar',
    async () => {
      const filePath = '/workspace/main.typ'
      const workspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath: filePath,
        files: {
          [filePath]: createQuiverInsertionSource(
            '#align(center, diagram({\n  node((0, 0), [$A$])\n  node((1, 0), [$B$])\n  edge((0, 0), (1, 0), `->`)\n}))'
          )
        }
      })
      const service = createDocumentIntelligenceService({
        command: 'cargo',
        args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
        cwd: repoRootPath
      })

      try {
        const pages = await service.compileToSvgPages({ workspace })
        expect(pages).toHaveLength(1)
        expect(pages[0].svg).toContain('<svg')
      } finally {
        service.dispose?.()
      }
    },
    60_000
  )

  test.skipIf(!cachedFletcherPackage)(
    'compiles Fletcher math labels after the Quiver TeX-to-Typst export boundary',
    async () => {
      const filePath = '/workspace/main.typ'
      const workspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath: filePath,
        files: {
          [filePath]: createQuiverInsertionSource(
            '#align(center, diagram({\n  node((0, 0), [$bullet$])\n}))'
          )
        }
      })
      const service = createDocumentIntelligenceService({
        command: 'cargo',
        args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
        cwd: repoRootPath
      })

      try {
        const pages = await service.compileToSvgPages({ workspace })
        expect(pages).toHaveLength(1)
        expect(pages[0].svg).toContain('<svg')
      } finally {
        service.dispose?.()
      }
    },
    60_000
  )
})
