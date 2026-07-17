import { describe, expect, test } from 'vitest'

import { captureContentImportTarget } from '../../../src/renderer/src/content-import/runtime'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../src/renderer/src/editor/state'

describe('content import target capture', () => {
  test('captures the exact active Source Monaco selection without a Document range', () => {
    const initial = createInitialEditorState('Before')
    const state = {
      ...initial,
      mode: 'split' as const,
      activeEditingSurface: 'source' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({
      state,
      activeMonaco: {
        surface: 'source',
        filePath: state.workspace.mainFilePath,
        value: 'Before',
        start: 3,
        end: 3
      }
    })).toEqual({
      surface: 'source',
      filePath: state.workspace.mainFilePath,
      startOffset: 3,
      endOffset: 3,
      expectedSource: 'Before',
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('captures a Document provider range when Document owns focus', () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const state = applySelectedSourceRange(initial, createSourceRangeForSelection({
      source,
      mainFilePath: initial.workspace.mainFilePath,
      selection: { start: 2, end: 5 }
    }))

    expect(captureContentImportTarget({ state, activeMonaco: null })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: 2,
      endOffset: 5,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('falls back to the captured end of the main file without a Document caret', () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const state = {
      ...initial,
      activeEditingSurface: 'document' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({ state, activeMonaco: null })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: source.length,
      endOffset: source.length,
      expectedSource: source,
      expectedRevision: state.workspace.sourceRevision
    })
  })

  test('falls back to the captured end of the main file for a stale Monaco surface', () => {
    const initial = createInitialEditorState('Before')
    const state = {
      ...initial,
      mode: 'split' as const,
      activeEditingSurface: 'source' as const,
      selectedSourceRange: null
    }

    expect(captureContentImportTarget({
      state,
      activeMonaco: {
        surface: 'prefix',
        filePath: state.workspace.mainFilePath,
        value: 'Before',
        start: 3,
        end: 3
      }
    })).toEqual({
      surface: 'document',
      filePath: state.workspace.mainFilePath,
      startOffset: 'Before'.length,
      endOffset: 'Before'.length,
      expectedSource: 'Before',
      expectedRevision: state.workspace.sourceRevision
    })
  })
})
