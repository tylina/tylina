// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../src/renderer/src/editor/state'
import { projectWorkspaceSourceSnapshot } from '../../../src/renderer/src/editor/source-repository/editor-state-projection'
import { initializeTylinaMonacoServices } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import { MonacoWorkspaceSourceRepository } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-source-repository'
import {
  applyInitialDocumentPrefixEdit,
  insertEmptyDocumentPrefixLine,
  removeUnmodifiedTemporaryDocumentPrefixLine
} from '../../../src/renderer/src/document/prefix-area/source-command'

const repositories: MonacoWorkspaceSourceRepository[] = []

beforeAll(() => {
  initializeTylinaMonacoServices()
})

afterEach(() => {
  for (const repository of repositories.splice(0)) repository.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
})

describe('Document Prefix source command', () => {
  test('inserts one undoable leading line before first-line visual content', async () => {
    const source = '= Introduction\n'
    const state = createInitialEditorState(source)
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!

    const inserted = insertEmptyDocumentPrefixLine({ state, repository, prefix })

    expect(inserted?.source).toBe('\n= Introduction\n')
    expect(inserted?.range.start.offset).toBe(0)
    expect(inserted?.range.end.offset).toBe(1)
    expect(inserted?.state.activeEditingSurface).toBe('prefix')
    expect(inserted?.state.selectedSourceRange?.start.offset).toBe(0)
    expect(inserted?.state.selectedSourceRange?.end.offset).toBe(0)
    expect(inserted?.temporaryLineSession).not.toBeNull()

    expect(await repository.undo(state.workspace.mainFilePath)).toMatchObject({
      status: 'applied'
    })
    expect(readMainSource(repository)).toBe(source)
  })

  test('removes its own unmodified temporary line without leaving an undo step', async () => {
    const source = '= Introduction\n'
    const state = createInitialEditorState(source)
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const inserted = insertEmptyDocumentPrefixLine({ state, repository, prefix })!

    const removed = removeUnmodifiedTemporaryDocumentPrefixLine({
      state: inserted.state,
      repository,
      session: inserted.temporaryLineSession!
    })

    expect(removed?.source).toBe(source)
    expect(removed?.range.start.offset).toBe(0)
    expect(removed?.range.end.offset).toBe(0)
    expect(readMainSource(repository)).toBe(source)
    expect(await repository.undo(state.workspace.mainFilePath)).toMatchObject({
      status: 'noop'
    })
  })

  test('restores the history boundary that existed before the temporary line', async () => {
    const originalSource = '= Introduction\n'
    let state = createInitialEditorState(originalSource)
    const repository = createRepository(state)
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(snapshot.mainFilePath)!
    const previousEdit = repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath: snapshot.mainFilePath,
      fileVersion: file.version,
      edits: [{ start: originalSource.length, end: originalSource.length, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: originalSource.length, head: originalSource.length },
      afterSelection: { anchor: originalSource.length + 1, head: originalSource.length + 1 }
    })
    if (previousEdit.status !== 'applied') throw new Error('setup edit failed')
    state = projectWorkspaceSourceSnapshot(state, previousEdit.snapshot)
    const source = `${originalSource}!`
    state = applySelectedSourceRange(state, createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: source.length, end: source.length }
    })!)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const inserted = insertEmptyDocumentPrefixLine({ state, repository, prefix })!

    expect(removeUnmodifiedTemporaryDocumentPrefixLine({
      state: inserted.state,
      repository,
      session: inserted.temporaryLineSession!
    })?.source).toBe(source)
    expect(await repository.undo(state.workspace.mainFilePath)).toMatchObject({
      status: 'applied'
    })
    expect(readMainSource(repository)).toBe(originalSource)
  })

  test('does not remove the temporary line after any source input', () => {
    const source = '= Introduction\n'
    const state = createInitialEditorState(source)
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!
    const inserted = insertEmptyDocumentPrefixLine({ state, repository, prefix })!
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(snapshot.mainFilePath)!
    repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath: snapshot.mainFilePath,
      fileVersion: file.version,
      edits: [{ start: 0, end: 0, insert: '#' }],
      operation: { kind: 'typing', text: '#' },
      beforeSelection: { anchor: 0, head: 0 },
      afterSelection: { anchor: 1, head: 1 }
    })

    expect(removeUnmodifiedTemporaryDocumentPrefixLine({
      state: inserted.state,
      repository,
      session: inserted.temporaryLineSession!
    })).toBeNull()
    expect(readMainSource(repository)).toBe('#\n= Introduction\n')
  })

  test('does not add a redundant line to an already empty document', () => {
    const state = createInitialEditorState('')
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source: '',
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!

    expect(insertEmptyDocumentPrefixLine({ state, repository, prefix })).toBeNull()
    expect(readMainSource(repository)).toBe('')
  })

  test('does not claim a real leading blank line as temporary', () => {
    const source = '\n= Introduction\n'
    const state = createInitialEditorState(source)
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 1 }
    })!

    expect(insertEmptyDocumentPrefixLine({ state, repository, prefix })).toBeNull()
    expect(readMainSource(repository)).toBe(source)
  })

  test('tracks and removes the model EOL as one temporary line', () => {
    const source = '= Introduction\r\n'
    const state = createInitialEditorState(source)
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source,
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!

    const inserted = insertEmptyDocumentPrefixLine({ state, repository, prefix })!
    expect(inserted.source).toBe('\r\n= Introduction\r\n')
    expect(inserted.range.end.offset).toBe(2)
    expect(removeUnmodifiedTemporaryDocumentPrefixLine({
      state: inserted.state,
      repository,
      session: inserted.temporaryLineSession!
    })?.source).toBe(source)
  })

  test('applies an empty-document Lens trigger as one Prefix typing edit', async () => {
    const state = createInitialEditorState('')
    const repository = createRepository(state)
    const prefix = createSourceRangeForSelection({
      source: '',
      mainFilePath: state.workspace.mainFilePath,
      selection: { start: 0, end: 0 }
    })!

    const edited = applyInitialDocumentPrefixEdit({
      state,
      repository,
      prefix,
      request: {
        range: prefix,
        initialEdit: {
          replacement: '#',
          selection: { start: 1, end: 1 }
        }
      }
    })

    expect(edited?.source).toBe('#')
    expect(edited?.range.end.offset).toBe(1)
    expect(edited?.state.activeEditingSurface).toBe('prefix')
    expect(edited?.state.selectedSourceRange?.start.offset).toBe(1)
    expect(await repository.undo(state.workspace.mainFilePath)).toMatchObject({
      status: 'applied'
    })
    expect(readMainSource(repository)).toBe('')
  })
})

function createRepository(
  state: ReturnType<typeof createInitialEditorState>
): MonacoWorkspaceSourceRepository {
  const repository = new MonacoWorkspaceSourceRepository({
    id: 'workspace-test',
    rootPath: state.workspace.rootPath,
    mainFilePath: state.workspace.mainFilePath,
    files: Object.fromEntries(
      Object.entries(state.workspace.files).map(([path, file]) => [path, file.contents])
    ),
    languageId: 'plaintext'
  })
  repositories.push(repository)
  return repository
}

function readMainSource(repository: MonacoWorkspaceSourceRepository): string | undefined {
  const snapshot = repository.getSnapshot()
  return snapshot.files.get(snapshot.mainFilePath)?.text.getText()
}
