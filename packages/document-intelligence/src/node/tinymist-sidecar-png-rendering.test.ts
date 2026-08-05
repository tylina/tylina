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

      const thumbnail = await client.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 24
      })
      expect(thumbnail).toMatchObject({
        pageIndex: 0,
        pageSize: { width: 144, height: 72 },
        pixelWidth: 48,
        pixelHeight: 24,
        ppi: 24
      })

      const overview = await client.renderPngOverview({
        workspace,
        startPageIndex: 0,
        pageCount: 8,
        ppi: 48
      })
      expect(overview.totalPageCount).toBe(2)
      expect(overview.pages.map((candidate) => candidate.pageIndex)).toEqual([0, 1])
      expect(overview.pages[0]).toMatchObject({
        pixelWidth: 96,
        pixelHeight: 48,
        ppi: 48
      })
      for (const candidate of overview.pages) {
        expect(Buffer.from(candidate.pngBase64, 'base64').subarray(0, 8))
          .toEqual(pngSignature)
      }
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('rejects invalid page, PPI, and pixel-budget requests before rendering', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]:
          '#set page(width: 2000pt, height: 2000pt)\n' +
          'Large page.\n#pagebreak()\nSecond large page.\n'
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
        pageIndex: 2,
        ppi: 144
      })).rejects.toThrow('page index 2 is out of range')
      await expect(client.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 600
      })).rejects.toThrow('PPI must be between 12 and 288')
      await expect(client.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 11
      })).rejects.toThrow('PPI must be between 12 and 288')
      await expect(client.renderPngOverview({
        workspace,
        startPageIndex: 0,
        pageCount: 9,
        ppi: 48
      })).rejects.toThrow('page count must be between 1 and 8')
      await expect(client.renderPngOverview({
        workspace,
        startPageIndex: 0,
        pageCount: 1,
        ppi: 100
      })).rejects.toThrow('overview PPI must be between 36 and 72')
      await expect(client.renderPngOverview({
        workspace,
        startPageIndex: 0,
        pageCount: 2,
        ppi: 72
      })).rejects.toThrow('exceeds the 4500000 aggregate pixel limit')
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
