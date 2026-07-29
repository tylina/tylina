import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('Tinymist sidecar PNG rendering', () => {
  test('renders exactly one requested page at the requested PPI', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]:
          '#set page(width: 144pt, height: 72pt, margin: 8pt)\n' +
          'First page.\n#pagebreak()\nSecond page.\n'
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const page = await client.renderPngPage({
        workspace,
        pageIndex: 1,
        ppi: 144
      })

      expect(page).toMatchObject({
        pageIndex: 1,
        pageSize: { width: 144, height: 72 },
        pixelWidth: 288,
        pixelHeight: 144,
        ppi: 144
      })
      expect(Buffer.from(page.pngBase64, 'base64').subarray(0, 8)).toEqual(pngSignature)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('rejects invalid page, PPI, and pixel-budget requests before rendering', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: '#set page(width: 2000pt, height: 2000pt)\nLarge page.\n'
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      await expect(client.renderPngPage({
        workspace,
        pageIndex: 1,
        ppi: 144
      })).rejects.toThrow('page index 1 is out of range')
      await expect(client.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 600
      })).rejects.toThrow('PPI must be between 36 and 288')
      await expect(client.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 288
      })).rejects.toThrow('exceeds the 16000000 pixel limit')
      const thinWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: {
          [mainFilePath]:
            '#set page(width: 1pt, height: 100000pt, margin: 0pt)\nThin page.\n'
        }
      })
      await expect(client.renderPngPage({
        workspace: thinWorkspace,
        pageIndex: 0,
        ppi: 36
      })).rejects.toThrow('exceeds the 16384 pixel dimension limit')
    } finally {
      client.dispose()
    }
  }, 60_000)
})
