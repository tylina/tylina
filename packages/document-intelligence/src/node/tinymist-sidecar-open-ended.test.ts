import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('preserves open-ended target capabilities through the real sidecar adapter', async () => {
  const source = 'A #sym.AA;'
  const symbolStart = source.indexOf('#sym.AA')
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: { [mainFilePath]: source }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const target = await client.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: symbolStart + 1,
      context: {
        selectedStartOffset: symbolStart,
        selectedEndOffset: symbolStart,
        originStartOffset: symbolStart,
        originEndOffset: symbolStart,
        direction: 'right'
      }
    })

    expect(target).toMatchObject({
      kind: 'visibleStructure',
      openEnded: true,
      range: {
        start: { offset: symbolStart },
        end: { offset: source.length }
      }
    })
  } finally {
    client.dispose()
  }
}, 60_000)
