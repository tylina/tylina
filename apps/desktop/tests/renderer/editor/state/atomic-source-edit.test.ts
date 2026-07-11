import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import {
  applyAtomicSourceEdit,
  applyDocumentTextInput,
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace
} from '../../../../src/renderer/src/editor/state'

import { createSourceRangeForOffsets } from './helpers'

describe('atomic source edits', () => {
  test('commits an exact main-file replacement without entering the typing draft state', () => {
    const source = 'Text\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text></svg>'
      }
    ])
    const insertionOffset = source.indexOf('\n')
    const edited = applyAtomicSourceEdit(rendered, {
      filePath: rendered.workspace.mainFilePath,
      startOffset: insertionOffset,
      endOffset: insertionOffset,
      replacement: '#sym.Alpha '
    })

    expect(edited.source).toBe('Text#sym.Alpha \n')
    expect(edited.workspace.files[edited.workspace.mainFilePath]?.contents).toBe(edited.source)
    expect(edited.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(edited.pendingSourcePatch).toBeNull()
    expect(edited.selectedSourceRange?.start.offset).toBe(
      insertionOffset + '#sym.Alpha '.length
    )
  })

  test('edits the targeted workspace file instead of assuming the main file', () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: {
        '/project/main.typ': '#include "chapter.typ"\n',
        '/project/chapter.typ': 'Chapter\n'
      }
    })
    const state = createInitialEditorStateFromWorkspace(workspace)
    const edited = applyAtomicSourceEdit(state, {
      filePath: '/project/chapter.typ',
      startOffset: 'Chapter'.length,
      endOffset: 'Chapter'.length,
      replacement: '#sym.Alpha '
    })

    expect(edited.workspace.files['/project/chapter.typ']?.contents).toBe(
      'Chapter#sym.Alpha \n'
    )
    expect(edited.workspace.files['/project/main.typ']?.contents).toBe(
      '#include "chapter.typ"\n'
    )
    expect(edited.selectedSourceRange?.filePath).toBe('/project/chapter.typ')
  })

  test('refuses to overwrite an unrelated pending Document edit', () => {
    const source = 'Text\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text></svg>'
      }
    ])
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, 2)
    )
    const typingDraft = applyDocumentTextInput(selected, 'x')

    expect(applyAtomicSourceEdit(typingDraft, {
      filePath: typingDraft.workspace.mainFilePath,
      startOffset: 3,
      endOffset: 3,
      replacement: '#sym.Alpha '
    })).toBe(typingDraft)
  })
})
