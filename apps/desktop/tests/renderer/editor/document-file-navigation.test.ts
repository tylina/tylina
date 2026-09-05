import { describe, expect, test } from 'vitest'

import {
  canDocumentInteractWithSourceRange,
  createDocumentInteractableFilePaths,
  createDefaultDocumentFileNavigationPolicy,
  createInitialEditorStateFromWorkspace,
  isDocumentFileInvisible,
  normalizeDocumentFileNavigationPolicy,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible
} from '../../../../../packages/editor/src/editor/state'
import { createWorkspaceState } from '@tylina/document-intelligence'

const rootPath = '/project'
const mainFilePath = `${rootPath}/main.typ`
const templateFilePath = `${rootPath}/template.typ`
const libFilePath = `${rootPath}/lib.typ`
const chapterFilePath = `${rootPath}/chapter.typ`

describe('Document file navigation policy', () => {
  test('defaults template.typ and lib.typ to invisible without hiding ordinary Typst files', () => {
    const policy = createDefaultDocumentFileNavigationPolicy()

    expect(isDocumentFileInvisible(policy, templateFilePath)).toBe(true)
    expect(isDocumentFileInvisible(policy, libFilePath)).toBe(true)
    expect(isDocumentFileInvisible(policy, chapterFilePath)).toBe(false)
  })

  test('remembers an explicit visible override for a heuristically invisible file', () => {
    const state = createState()
    const visibleTemplate = toggleDocumentFileInvisible(state, templateFilePath)

    expect(isDocumentFileInvisible(visibleTemplate.documentFileNavigationPolicy, templateFilePath))
      .toBe(false)
  })

  test('keeps focus unique and makes focus mutually exclusive with invisible', () => {
    const state = toggleDocumentFileInvisible(createState(), chapterFilePath)
    const focusedChapter = toggleDocumentFileFocus(state, chapterFilePath)
    const focusedMain = toggleDocumentFileFocus(focusedChapter, mainFilePath)

    expect(focusedChapter.documentFileNavigationPolicy.focusFilePath).toBe(chapterFilePath)
    expect(isDocumentFileInvisible(
      focusedChapter.documentFileNavigationPolicy,
      chapterFilePath
    )).toBe(false)
    expect(focusedMain.documentFileNavigationPolicy.focusFilePath).toBe(mainFilePath)
  })

  test('toggles ignore and focus for a structural Typst file before its text is loaded', () => {
    const state = createInitialEditorStateFromWorkspace(
      createWorkspaceState({
        rootPath,
        mainFilePath,
        filePaths: [mainFilePath, chapterFilePath],
        files: { [mainFilePath]: 'Main' }
      }),
      'workspace'
    )

    const invisible = toggleDocumentFileInvisible(state, chapterFilePath)
    const focused = toggleDocumentFileFocus(invisible, chapterFilePath)

    expect(invisible.documentFileNavigationPolicy.visibilityOverrides[chapterFilePath])
      .toBe('invisible')
    expect(focused.documentFileNavigationPolicy.focusFilePath).toBe(chapterFilePath)
    expect(isDocumentFileInvisible(focused.documentFileNavigationPolicy, chapterFilePath))
      .toBe(false)
  })

  test('keeps the visible state created by Focus after normalization and Focus removal', () => {
    const focusedTemplate = toggleDocumentFileFocus(createState(), templateFilePath)
    const normalizedPolicy = normalizeDocumentFileNavigationPolicy({
      policy: focusedTemplate.documentFileNavigationPolicy,
      filePaths: Object.keys(focusedTemplate.workspace.files)
    })
    const normalizedState = {
      ...focusedTemplate,
      documentFileNavigationPolicy: normalizedPolicy
    }
    const unfocusedTemplate = toggleDocumentFileFocus(normalizedState, templateFilePath)

    expect(normalizedPolicy.visibilityOverrides[templateFilePath]).toBe('visible')
    expect(isDocumentFileInvisible(
      unfocusedTemplate.documentFileNavigationPolicy,
      templateFilePath
    )).toBe(false)
  })

  test('admits only the focus file and rejects invisible files at the Document boundary', () => {
    const focused = toggleDocumentFileFocus(createState(), chapterFilePath)

    expect(canDocumentInteractWithSourceRange(focused, range(chapterFilePath))).toBe(true)
    expect(canDocumentInteractWithSourceRange(focused, range(mainFilePath))).toBe(false)
    expect(createDocumentInteractableFilePaths(focused)).toEqual([chapterFilePath])

    const unfocused = toggleDocumentFileFocus(focused, chapterFilePath)
    expect(canDocumentInteractWithSourceRange(unfocused, range(mainFilePath))).toBe(true)
    expect(canDocumentInteractWithSourceRange(unfocused, range(templateFilePath))).toBe(false)
    expect(createDocumentInteractableFilePaths(unfocused)).toEqual([
      mainFilePath,
      chapterFilePath
    ])
  })
})

function createState() {
  return createInitialEditorStateFromWorkspace(
    createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: 'Main',
        [templateFilePath]: 'Template',
        [libFilePath]: 'Library',
        [chapterFilePath]: 'Chapter'
      }
    }),
    'workspace'
  )
}

function range(filePath: string) {
  return {
    filePath,
    start: { path: filePath, offset: 0, line: 0, column: 0 },
    end: { path: filePath, offset: 0, line: 0, column: 0 }
  }
}
