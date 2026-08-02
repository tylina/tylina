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
      },
      textEditRange: {
        start: { offset: caret - 1 },
        end: { offset: caret }
      }
    })

    const unicodeSource = '😀 before *can’t* after'
    const wordStart = unicodeSource.indexOf('can’t')
    const unicodeWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: unicodeSource }
    })
    const unicodeTarget = await client.documentTargetForSourceOffset({
      workspace: unicodeWorkspace,
      filePath: mainFilePath,
      offset: wordStart + 2,
      context: {
        selectedStartOffset: wordStart + 2,
        selectedEndOffset: wordStart + 2,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'point'
      }
    })
    expect(unicodeTarget).toMatchObject({
      kind: 'text',
      textEditRange: {
        start: { offset: wordStart },
        end: { offset: wordStart + 'can’t'.length }
      },
      inlineMarkups: [{
        kind: 'strong',
        markerProjection: 'escapedMarkup',
        contentRange: {
          start: { offset: wordStart },
          end: { offset: wordStart + 'can’t'.length }
        }
      }]
    })

    const emptyBlockSource = '#rect[]\n'
    const emptyBlockWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: emptyBlockSource }
    })
    const emptyBlockTarget = await client.documentTargetForSourceOffset({
      workspace: emptyBlockWorkspace,
      filePath: mainFilePath,
      offset: '#rect['.length,
      context: {
        selectedStartOffset: '#rect[]'.length,
        selectedEndOffset: '#rect[]'.length,
        originStartOffset: '#rect[]'.length,
        originEndOffset: '#rect[]'.length,
        direction: 'left'
      }
    })
    expect(emptyBlockTarget).toMatchObject({
      kind: 'text',
      placeholderAnchor: true,
      range: {
        start: { offset: '#rect['.length },
        end: { offset: '#rect['.length }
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
      inlineMarkups: [{
        kind: 'strong',
        markerProjection: 'escapedMarkup',
        range: { start: { offset: 0 }, end: { offset: pairSource.length } },
        openingMarkerRange: { start: { offset: 0 }, end: { offset: 1 } },
        contentRange: {
          start: { offset: 1 },
          end: { offset: pairSource.length - 1 }
        },
        closingMarkerRange: {
          start: { offset: pairSource.length - 1 },
          end: { offset: pairSource.length }
        },
        exitTextInputPlanning: true
      }]
    })

    const codeRawSource = '#let f(value) = value\n#f(`read()`)'
    const rawContentStart = codeRawSource.indexOf('read()')
    const codeRawTarget = await client.documentTargetForSourceOffset({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: codeRawSource }
      }),
      filePath: mainFilePath,
      offset: rawContentStart + 2
    })
    expect(codeRawTarget).toMatchObject({
      kind: 'text',
      inlineMarkups: [{
        kind: 'raw',
        contentRange: {
          start: { offset: rawContentStart },
          end: { offset: rawContentStart + 'read()'.length }
        }
      }]
    })
    expect(codeRawTarget?.inlineMarkups?.[0]?.markerProjection).toBeUndefined()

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
