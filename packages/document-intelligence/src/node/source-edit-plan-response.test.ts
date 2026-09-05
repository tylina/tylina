import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { convertSourceEditPlanResponse } from '../protocol/source-edit-plan-response'

describe('Tinymist source edit plan responses', () => {
  test('converts a provider UTF-8 caret offset inside non-ASCII replacement text', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'Before' }
    })

    expect(convertSourceEditPlanResponse(workspace, mainFilePath, {
      sourceEditPlan: {
        replacement: '中文|',
        blankPreviewSource: '#preview[中文]',
        selectionOffset: 6,
        replaceStartOffset: 0,
        replaceEndOffset: 0
      }
    })).toMatchObject({
      replacement: '中文|',
      blankPreviewSource: '#preview[中文]',
      selectionOffset: 2,
      replaceStartOffset: 0,
      replaceEndOffset: 0
    })
  })
})
