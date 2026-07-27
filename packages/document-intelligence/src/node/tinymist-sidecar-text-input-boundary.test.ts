import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('preserves provider-planned adjacent text boundaries through the real sidecar', async () => {
  const originalSource = '#strong[A].'
  const caret = originalSource.length
  const originalWorkspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: { [mainFilePath]: originalSource }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const target = await client.documentTargetForSourceOffset({
      workspace: originalWorkspace,
      filePath: mainFilePath,
      offset: caret,
      context: {
        selectedStartOffset: caret,
        selectedEndOffset: caret,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'point'
      }
    })
    expect(target).toMatchObject({
      kind: 'text',
      textInputPlanning: true,
      range: {
        start: { offset: caret },
        end: { offset: caret }
      }
    })

    const insertedSource = `${originalSource}中`
    const insertedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: insertedSource }
    })
    const plan = await client.prepareSourceEdit({
      workspace: insertedWorkspace,
      filePath: mainFilePath,
      startOffset: caret,
      endOffset: insertedSource.length,
      replacement: '中'
    })

    expect(plan).toEqual({
      replacement: ';.中',
      selectionOffset: 3,
      replaceStartOffset: '#strong[A]'.length,
      replaceEndOffset: insertedSource.length
    })

    const pairSource = '*bold*'
    const pairWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: pairSource }
    })
    const pairTarget = await client.documentTargetForSourceOffset({
      workspace: pairWorkspace,
      filePath: mainFilePath,
      offset: pairSource.length - 1,
      context: {
        selectedStartOffset: pairSource.length - 1,
        selectedEndOffset: pairSource.length - 1,
        originStartOffset: pairSource.length - 1,
        originEndOffset: pairSource.length - 1,
        direction: 'right',
        intent: 'inspectPair'
      }
    })
    expect(pairTarget).toMatchObject({
      paired: {
        kind: 'strong',
        exitTextInputPlanning: true
      }
    })

    const pairInsertedSource = `${pairSource}a`
    const pairPlan = await client.prepareSourceEdit({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: pairInsertedSource }
      }),
      filePath: mainFilePath,
      startOffset: pairSource.length,
      endOffset: pairInsertedSource.length,
      replacement: 'a'
    })
    expect(pairPlan).toEqual({
      replacement: '#[]a',
      selectionOffset: 4,
      replaceStartOffset: pairSource.length,
      replaceEndOffset: pairInsertedSource.length
    })
  } finally {
    client.dispose()
  }
}, 60_000)
