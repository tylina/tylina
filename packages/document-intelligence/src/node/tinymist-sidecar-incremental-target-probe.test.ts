import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('resolves a document target from the same snapshot as an incremental frame', async () => {
  const source = '#box[中文 visible\n\nAfter]\n'
  const visibleOffset = source.indexOf('中文') + 1
  const blankOffset = source.indexOf('\n\n') + 1
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: {
      [mainFilePath]: source
    }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const visibleFrame = await client.compileToIncrementalSvgFrame({
      workspace,
      full: true,
      documentTargetProbe: {
        filePath: mainFilePath,
        offset: visibleOffset
      }
    })
    expect(visibleFrame.probedDocumentTarget).toMatchObject({
      kind: 'text',
      range: {
        filePath: mainFilePath
      }
    })
    expect(visibleFrame.probedDocumentTarget?.range.start.offset)
      .toBeLessThanOrEqual(visibleOffset)
    expect(visibleFrame.probedDocumentTarget?.range.end.offset)
      .toBeGreaterThanOrEqual(visibleOffset)

    const blankFrame = await client.compileToIncrementalSvgFrame({
      workspace,
      full: false,
      documentTargetProbe: {
        filePath: mainFilePath,
        offset: blankOffset
      }
    })
    expect(blankFrame.probedDocumentTarget).toBeNull()
  } finally {
    client.dispose()
  }
}, 60_000)
