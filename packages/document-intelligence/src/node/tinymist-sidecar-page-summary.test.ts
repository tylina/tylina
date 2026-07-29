import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('returns page metadata without serializing SVG payloads', async () => {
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
    const summary = await client.renderPageSummary({ workspace })

    expect(summary).toEqual({
      pages: [
        { pageIndex: 0, pageSize: { width: 144, height: 72 } },
        { pageIndex: 1, pageSize: { width: 144, height: 72 } }
      ]
    })
    expect(JSON.stringify(summary)).not.toContain('<svg')
  } finally {
    client.dispose()
  }
}, 60_000)
