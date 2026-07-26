import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { createDocumentIntelligenceService } from '../../../src/main/document-intelligence/service'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))
const onePixelPng =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('pasted image real Typst boundary', () => {
  test('compiles an in-memory assets resource through the real sidecar', async () => {
    const rootPath = '/workspace'
    const mainFilePath = `${rootPath}/main.typ`
    const resourcePath = `${rootPath}/assets/image.png`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: { [mainFilePath]: '#image("assets/image.png", width: 10pt)\n' },
      resources: {
        [resourcePath]: {
          path: resourcePath,
          kind: 'image',
          contentsBase64: onePixelPng
        }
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
  }, 60_000)
})
