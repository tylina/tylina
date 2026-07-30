// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import {
  createWorkspaceState,
  type DocumentInlineMarkup,
  type SourceRange
} from '@tylina/document-intelligence'

import {
  applyRenderedSvgPages,
  applyDocumentInlineMarkupTargetProjection,
  applyDocumentTargetMoveIntent,
  applySelectedSourceRange,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  inspectDocumentFeedbackInvariant
} from '../../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../../src/renderer/src/editor/state'
import { createCollapsedSourceRange } from '../../../../src/renderer/src/editor/source-text'
import { DocumentSourceCommands } from '../../../../src/renderer/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceChange } from '../../../../src/renderer/src/editor/source-repository/editor-state-projection'
import { readWorkspaceMainSource } from '../../../../src/renderer/src/editor/workspace-source'

const runtimes: EditorSourceRuntime[] = []

afterEach(() => {
  for (const runtime of runtimes.splice(0)) {
    runtime.dispose()
  }
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createHarness(source = 'Main') {
  let state = createInitialEditorState(source)
  state = applySelectedSourceRange(
    state,
    createCollapsedSourceRange({
      source,
      mainFilePath: state.workspace.mainFilePath,
      offset: source.length
    })
  )
  return createHarnessFromState(state)
}

function createHarnessFromState(initialState: EditorState) {
  let state = initialState
  const queuedUpdates: Array<(state: EditorState) => EditorState> = []
  const runtime = new EditorSourceRuntime({
    workspace: state.workspace,
    onChange(change) {
      queuedUpdates.push((current) => projectWorkspaceSourceChange(current, change))
    }
  })
  runtimes.push(runtime)
  const commands = new DocumentSourceCommands({
    repository: () => runtime.repository,
    getState: () => state,
    setState(update) {
      queuedUpdates.push(update)
    }
  })

  return {
    commands,
    runtime,
    flush() {
      for (const update of queuedUpdates.splice(0)) {
        state = update(state)
      }
      return state
    },
    getState() {
      return state
    },
    setState(nextState: EditorState) {
      state = nextState
    }
  }
}

describe('DocumentSourceCommands', () => {
  test('keeps a two-newline paragraph insertion separate from adjacent typing', async () => {
    const harness = createHarness('Alpha')

    expect(harness.commands.insertText('x')?.status).toBe('applied')
    harness.flush()
    expect(harness.commands.insertText('\n\n')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Alphax\n\n')

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Alphax')
    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Alpha')
  })

  test('pastes at a captured Source range after modal focus clears Document selection', () => {
    const source = 'Before'
    const initial = createInitialEditorState(source)
    const harness = createHarnessFromState({
      ...initial,
      mode: 'split',
      activeEditingSurface: 'source',
      selectedSourceRange: null
    })

    expect(harness.commands.pasteAtCapturedRange({
      text: ' inserted ',
      filePath: initial.workspace.mainFilePath,
      start: 3,
      end: 3,
      expectedSource: source,
      expectedRevision: initial.workspace.sourceRevision
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Bef inserted ore')
    expect(state.selectedSourceRange?.start.offset).toBe(3)
    expect(state.selectedSourceRange?.end.offset).toBe(13)
  })

  test('rejects a captured paste after its source revision becomes stale', () => {
    const source = 'Before'
    const harness = createHarness(source)

    expect(harness.commands.pasteAtCapturedRange({
      text: ' inserted ',
      filePath: harness.getState().workspace.mainFilePath,
      start: 3,
      end: 3,
      expectedSource: source,
      expectedRevision: harness.getState().workspace.sourceRevision + 1
    })).toBeNull()
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test('selects the complete inserted source after a standalone paste', async () => {
    const harness = createHarness('Before ')

    expect(harness.commands.paste('*pasted*')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Before *pasted*')
    expect(state.selectedSourceRange?.start.offset).toBe('Before '.length)
    expect(state.selectedSourceRange?.end.offset).toBe('Before *pasted*'.length)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Before ')
  })

  test('inserts an exact paragraph break below the current source line as one edit', () => {
    const source = 'Alpha beta\nOmega'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      createCollapsedSourceRange({
        source,
        mainFilePath: '/untitled/main.typ',
        offset: 2
      })
    )
    const harness = createHarnessFromState(initial)

    expect(harness.commands.insertLineBelow('\n\n')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Alpha beta\n\n\nOmega')
    expect(state.selectedSourceRange?.start.offset).toBe('Alpha beta\n\n'.length)
    expect(state.selectedSourceRange?.end.offset).toBe('Alpha beta\n\n'.length)
  })

  test('preserves CRLF while inserting an exact paragraph break', () => {
    const source = 'Alpha beta\r\nOmega'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      createCollapsedSourceRange({
        source,
        mainFilePath: '/untitled/main.typ',
        offset: 2
      })
    )
    const harness = createHarnessFromState(initial)

    expect(harness.commands.insertLineBelow('\n\n')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe(
      'Alpha beta\r\n\r\n\r\nOmega'
    )
    expect(state.selectedSourceRange?.start.offset).toBe(
      'Alpha beta\r\n\r\n'.length
    )
    expect(state.selectedSourceRange?.end.offset).toBe(
      'Alpha beta\r\n\r\n'.length
    )
  })

  test('commits rich paste source and image resources in one workspace edit', () => {
    const harness = createHarness('Before ')
    const resource = {
      path: '/untitled/assets/diagram.png',
      kind: 'image' as const,
      contentsBase64: 'iVBORw0K'
    }

    expect(harness.commands.pasteWithResources(
      '#image("assets/diagram.png");',
      [resource]
    )?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe(
      'Before #image("assets/diagram.png");'
    )
    expect(state.workspace.resources[resource.path]).toEqual(resource)
    expect(state.selectedSourceRange?.start.offset).toBe('Before '.length)
    expect(state.selectedSourceRange?.end.offset).toBe(
      'Before #image("assets/diagram.png");'.length
    )
  })

  test('replaces a selected semantic target as one standalone source edit', async () => {
    const source = '<target>'
    const initial = createInitialEditorState(source)
    const targetRange = {
      filePath: initial.workspace.mainFilePath,
      start: { path: initial.workspace.mainFilePath, offset: 0, line: 0, column: 0 },
      end: {
        path: initial.workspace.mainFilePath,
        offset: source.length,
        line: 0,
        column: source.length
      }
    }
    const selected = applyDocumentTargetMoveIntent(initial, {
      kind: 'provider-coarse',
      range: targetRange,
      returnRange: targetRange,
      fromDirection: 'right',
      openEnded: true
    })!
    const harness = createHarnessFromState(selected)

    expect(harness.commands.replaceSelection('<target> ')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('<target> ')
    expect(state.selectedSourceRange?.start.offset).toBe('<target> '.length)
    expect(state.documentProviderCoarseTarget).toBeNull()

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test.each([
    ['paste', '*replacement*'],
    ['cut', '']
  ] as const)('%s replaces a selected coarse structure atomically', async (command, expected) => {
    const source = '#rect[Text]'
    const initial = createInitialEditorState(source)
    const targetRange = {
      filePath: initial.workspace.mainFilePath,
      start: { path: initial.workspace.mainFilePath, offset: 0, line: 0, column: 0 },
      end: {
        path: initial.workspace.mainFilePath,
        offset: source.length,
        line: 0,
        column: source.length
      }
    }
    const selected = applyDocumentTargetMoveIntent(initial, {
      kind: 'provider-coarse',
      range: targetRange,
      returnRange: targetRange,
      fromDirection: 'right'
    })!
    const harness = createHarnessFromState(selected)

    const result = command === 'paste'
      ? harness.commands.paste(expected)
      : harness.commands.cut()
    expect(result?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe(expected)
    expect(state.documentProviderCoarseTarget).toBeNull()
    if (command === 'paste') {
      expect(state.selectedSourceRange?.start.offset).toBe(0)
      expect(state.selectedSourceRange?.end.offset).toBe(expected.length)
    }

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test.each(['*', '_', '`'] as const)(
    'inserts the %s pair as one atomic edit with a placeholder caret inside',
    async (marker) => {
    const harness = createHarness('Text')

      expect(harness.commands.wrapSelection(marker)?.status).toBe('applied')

      const state = harness.flush()
      const pairedSource = `Text${marker}${marker}`
      const caret = `Text${marker}`.length
      expect(readWorkspaceMainSource(state.workspace)).toBe(pairedSource)
      expect(state.selectedSourceRange?.start.offset).toBe(caret)
      expect(state.selectedSourceRange?.end.offset).toBe(caret)
      expect(state.documentAnchor?.selectedSourceRange).toEqual(state.selectedSourceRange)
      expect(createEditorCompileWorkspace(state).files[
        state.workspace.mainFilePath
      ]?.contents).toBe(`Text${marker}\u00A0${marker}`)

      await harness.runtime.repository.undo('/untitled/main.typ')
      expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Text')
    }
  )

  test('wraps a source-backed selection and keeps the complete paired structure selected', () => {
    const source = 'emph'
    const initial = applySelectedSourceRange(createInitialEditorState(source), {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', offset: 0, line: 0, column: 0 },
      end: { path: '/untitled/main.typ', offset: source.length, line: 0, column: source.length }
    })
    const harness = createHarnessFromState(initial)

    expect(harness.commands.wrapSelection('_')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('_emph_')
    expect(state.selectedSourceRange?.start.offset).toBe(0)
    expect(state.selectedSourceRange?.end.offset).toBe('_emph_'.length)
  })

  test('applies an Insert menu plan as one standalone Document source edit', async () => {
    const harness = createHarness('Text')

    expect(harness.commands.insertMarkup('strong-emphasis')?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Text*strong*')
    expect(state.selectedSourceRange?.start.offset).toBe('Text*'.length)
    expect(state.selectedSourceRange?.end.offset).toBe('Text*strong'.length)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Text')
  })

  test('applies an exact provider source command plan as one Document history edit', async () => {
    const source = '#underline[Text]'
    const initial = applySelectedSourceRange(createInitialEditorState(source), {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', offset: 0, line: 0, column: 0 },
      end: { path: '/untitled/main.typ', offset: source.length, line: 0, column: source.length }
    })
    const harness = createHarnessFromState(initial)

    expect(harness.commands.applySourceCommandPlan({
      expectedSource: source,
      expectedSelection: { start: 0, end: source.length },
      plan: {
        edits: [{ startOffset: 0, endOffset: source.length, replacement: 'Text' }],
        selectionStartOffset: 0,
        selectionEndOffset: 4
      }
    })?.status).toBe('applied')

    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Text')
    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test('applies a hover-captured command only to its exact source revision', () => {
    const source = 'Paragraph'
    const harness = createHarness(source)
    const revision = harness.runtime.repository.getSnapshot().revision

    expect(harness.commands.applySourceCommandPlanAtCapturedRange({
      filePath: '/untitled/main.typ',
      expectedSource: source,
      expectedRevision: revision,
      plan: {
        edits: [{ startOffset: 0, endOffset: 0, replacement: '= ' }],
        selectionStartOffset: 2,
        selectionEndOffset: source.length + 2
      }
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('= Paragraph')
    expect(state.selectedSourceRange?.start.offset).toBe(2)
    expect(state.selectedSourceRange?.end.offset).toBe('= Paragraph'.length)
  })

  test('keeps a captured blank-paragraph anchor out of canonical source and history', async () => {
    const source = 'Paragraph'
    const harness = createHarness(source)
    const revision = harness.runtime.repository.getSnapshot().revision

    expect(harness.commands.applySourceCommandPlanAtCapturedRange({
      filePath: '/untitled/main.typ',
      expectedSource: source,
      expectedRevision: revision,
      plan: {
        edits: [{ startOffset: source.length, endOffset: source.length, replacement: '\n\n' }],
        selectionStartOffset: source.length + 1,
        selectionEndOffset: source.length + 1
      },
      usePlaceholderAnchor: true
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('Paragraph\n\n')
    expect(readWorkspaceMainSource(state.workspace)).not.toContain('\u00A0')
    expect(state.documentAnchor?.selectedSourceRange).toEqual(state.selectedSourceRange)
    expect(createEditorCompileWorkspace(state).files['/untitled/main.typ']?.contents)
      .toBe('Paragraph\n\u00A0\n')

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test('rejects a hover-captured command after any intervening source edit', () => {
    const source = 'Paragraph'
    const harness = createHarness(source)
    const revision = harness.runtime.repository.getSnapshot().revision
    expect(harness.commands.insertText('!')?.status).toBe('applied')

    expect(harness.commands.applySourceCommandPlanAtCapturedRange({
      filePath: '/untitled/main.typ',
      expectedSource: source,
      expectedRevision: revision,
      plan: {
        edits: [{ startOffset: 0, endOffset: 0, replacement: '= ' }],
        selectionStartOffset: 2,
        selectionEndOffset: source.length + 2
      }
    })).toBeNull()
  })

  test('rebases a provider continuation before already accepted Document typing', () => {
    const source = '- item\nhello'
    const harness = createHarness(source)

    expect(harness.commands.applySourceCommandPlanPreservingSelection({
      expectedSource: source,
      plan: {
        edits: [{ startOffset: '- item\n'.length, endOffset: '- item\n'.length, replacement: '- ' }],
        selectionStartOffset: '- item\n- '.length,
        selectionEndOffset: '- item\n- '.length
      }
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('- item\n- hello')
    expect(state.selectedSourceRange?.start.offset).toBe('- item\n- hello'.length)
    expect(state.selectedSourceRange?.end.offset).toBe('- item\n- hello'.length)
  })

  test('places an idle Document caret after a provider continuation marker', () => {
    const source = '- item\n'
    const harness = createHarness(source)

    expect(harness.commands.applySourceCommandPlanPreservingSelection({
      expectedSource: source,
      plan: {
        edits: [{ startOffset: source.length, endOffset: source.length, replacement: '- ' }],
        selectionStartOffset: source.length + 2,
        selectionEndOffset: source.length + 2
      }
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('- item\n- ')
    expect(state.selectedSourceRange?.start.offset).toBe('- item\n- '.length)
  })

  test('applies a provider-planned input slot only to the exact active typing range', async () => {
    const harness = createHarness('/term')

    expect(harness.commands.applyPlannedInput({
      filePath: '/untitled/main.typ',
      startOffset: 0,
      expectedSource: '/term',
      replacement: '/ term:',
      selectionOffset: '/ term'.length
    })?.status).toBe('applied')

    const state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('/ term:')
    expect(state.selectedSourceRange?.start.offset).toBe('/ term'.length)
    expect(state.selectedSourceRange?.end.offset).toBe('/ term'.length)
    expect(state.documentAnchor?.selectedSourceRange).toEqual(state.selectedSourceRange)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('/term')
  })

  test('unwraps and deletes provider-confirmed pairs as standalone atomic edits', async () => {
    const source = '_emph_'
    const initial = applySelectedSourceRange(createInitialEditorState(source), {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', offset: 0, line: 0, column: 0 },
      end: { path: '/untitled/main.typ', offset: source.length, line: 0, column: source.length }
    })
    const harness = createHarnessFromState(initial)
    const pairRange = initial.selectedSourceRange!
    const contentRange = {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', offset: 1, line: 0, column: 1 },
      end: { path: '/untitled/main.typ', offset: 5, line: 0, column: 5 }
    }

    expect(harness.commands.unwrapPair(pairRange, contentRange)?.status).toBe('applied')
    let state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('emph')
    expect(state.selectedSourceRange?.start.offset).toBe(0)
    expect(state.selectedSourceRange?.end.offset).toBe('emph'.length)

    await harness.runtime.repository.undo('/untitled/main.typ')
    state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe(source)

    expect(harness.commands.deleteRange(pairRange)?.status).toBe('applied')
    state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('')
    expect(state.selectedSourceRange?.start.offset).toBe(0)
  })

  test('accepts every same-task character without waiting for React projection', () => {
    const harness = createHarness()

    for (const character of 'test') {
      expect(harness.commands.insertText(character)?.status).toBe('applied')
    }

    expect(readWorkspaceMainSource(harness.getState().workspace)).toBe('Main')
    expect(harness.runtime.repository.getSnapshot().revision).toBe(4)
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Maintest')
    expect(harness.getState().selectedSourceRange?.start.offset).toBe(8)
  })

  test('stops using the accepted typing caret after Document selection moves', () => {
    const harness = createHarness('alpha')

    expect(harness.commands.insertText('X')?.status).toBe('applied')
    let state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('alphaX')

    state = applySelectedSourceRange(
      state,
      createCollapsedSourceRange({
        source: 'alphaX',
        mainFilePath: state.workspace.mainFilePath,
        offset: 0
      })
    )
    harness.setState(state)

    expect(harness.commands.insertText('Y')?.status).toBe('applied')
    state = harness.flush()
    expect(readWorkspaceMainSource(state.workspace)).toBe('YalphaX')
    expect(state.selectedSourceRange?.start.offset).toBe(1)
  })

  test('does not reuse the accepted typing caret after Document selection clears', () => {
    const harness = createHarness('alpha')

    expect(harness.commands.insertText('X')?.status).toBe('applied')
    let state = harness.flush()
    state = applySelectedSourceRange(state, null)
    harness.setState(state)

    expect(harness.commands.insertText('Y')).toBeNull()
    expect(harness.runtime.repository.getSnapshot().files.get('/untitled/main.typ')?.text.getText())
      .toBe('alphaX')
  })

  test('accepts every character while an older compile is still pending', () => {
    const source = 'Main'
    const initial = applySelectedSourceRange(
      {
        ...createInitialEditorState(source),
        compileStatus: 'compiling'
      },
      createCollapsedSourceRange({
        source,
        mainFilePath: '/untitled/main.typ',
        offset: source.length
      })
    )
    const harness = createHarnessFromState(initial)

    for (const character of 'test') {
      expect(harness.commands.insertText(character)?.status).toBe('applied')
    }

    expect(harness.runtime.repository.getSnapshot().files.get('/untitled/main.typ')?.text.getText())
      .toBe('Maintest')
    expect(harness.flush().workspace.sourceRevision).toBe(4)
  })

  test('replaces a text selection and groups its continued typing naturally', async () => {
    const source = 'Hello'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      {
        filePath: '/untitled/main.typ',
        start: { path: '/untitled/main.typ', offset: 1, line: 0, column: 1 },
        end: { path: '/untitled/main.typ', offset: 4, line: 0, column: 4 }
      }
    )
    const harness = createHarnessFromState(initial)

    harness.commands.insertText('a')
    harness.commands.insertText('b')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Habo')

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('Hello')
  })

  test('keeps renderer marker characters as plain source input without line-prefix guesses', () => {
    const harness = createHarness('')

    harness.commands.insertText('=')

    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('=')
  })

  test('edits the provider-selected workspace file instead of hard-coding main', () => {
    const mainFilePath = '/project/main.typ'
    const chapterFilePath = '/project/chapter.typ'
    const chapterSource = 'Chapter'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: '#include "chapter.typ"',
        [chapterFilePath]: chapterSource
      }
    })
    const initialState = applySelectedSourceRange(
      createInitialEditorStateFromWorkspace(workspace),
      createCollapsedSourceRange({
        source: chapterSource,
        mainFilePath: chapterFilePath,
        offset: chapterSource.length
      })
    )
    const harness = createHarnessFromState(initialState)

    expect(harness.commands.insertText(' text')?.status).toBe('applied')

    const state = harness.flush()
    expect(state.workspace.files[mainFilePath]?.contents).toBe('#include "chapter.typ"')
    expect(state.workspace.files[chapterFilePath]?.contents).toBe('Chapter text')
    expect(state.selectedSourceRange?.filePath).toBe(chapterFilePath)
  })

  test('keeps composition preview and commit in the selected workspace file', () => {
    const mainFilePath = '/project/main.typ'
    const chapterFilePath = '/project/chapter.typ'
    const chapterSource = '中'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      files: {
        [mainFilePath]: '#include "chapter.typ"',
        [chapterFilePath]: chapterSource
      }
    })
    const initialState = applySelectedSourceRange(
      createInitialEditorStateFromWorkspace(workspace),
      createCollapsedSourceRange({
        source: chapterSource,
        mainFilePath: chapterFilePath,
        offset: chapterSource.length
      })
    )
    const harness = createHarnessFromState(initialState)

    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('文')
    const previewed = harness.flush()

    expect(previewed.documentComposition?.filePath).toBe(chapterFilePath)
    expect(createEditorCompileWorkspace(previewed).files[mainFilePath]?.contents)
      .toBe('#include "chapter.typ"')
    expect(createEditorCompileWorkspace(previewed).files[chapterFilePath]?.contents)
      .toBe('中文')

    expect(harness.commands.commitComposition('文')?.status).toBe('applied')
    expect(harness.flush().workspace.files[chapterFilePath]?.contents).toBe('中文')
  })

  test('uses Unicode source boundaries for consecutive deletion', async () => {
    const harness = createHarness('中😀文')

    harness.commands.delete('backspace')
    harness.commands.delete('backspace')

    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('中')
    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('中😀文')
  })

  test.each([
    ['combining mark', 'e\u0301'],
    ['emoji modifier', '👍🏽'],
    ['emoji ZWJ sequence', '👨‍👩‍👧‍👦'],
    ['regional indicator pair', '🇨🇳']
  ])('deletes a complete %s grapheme in either direction', async (_name, grapheme) => {
    const source = `A${grapheme}B`
    const initialState = createInitialEditorState(source)
    const filePath = initialState.workspace.mainFilePath
    const graphemeStart = 'A'.length
    const graphemeEnd = graphemeStart + grapheme.length
    const harness = createHarnessFromState(
      applySelectedSourceRange(
        initialState,
        createCollapsedSourceRange({
          source,
          mainFilePath: filePath,
          offset: graphemeEnd
        })
      )
    )

    expect(harness.commands.delete('backspace')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('AB')
    await harness.runtime.repository.undo(filePath)
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)

    harness.setState(applySelectedSourceRange(
      harness.getState(),
      createCollapsedSourceRange({
        source,
        mainFilePath: filePath,
        offset: graphemeStart
      })
    ))
    expect(harness.commands.delete('delete')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('AB')
    await harness.runtime.repository.undo(filePath)
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test.each([
    ['heading', '= \nAfter.\n', 2, '= After.\n'],
    ['list', '- \nAfter.\n', 2, '- After.\n'],
    ['enum', '+ \nAfter.\n', 2, '+ After.\n'],
    ['numbered enum', '1. \nAfter.\n', 3, '1. After.\n'],
    ['term', '/ :\nAfter.\n', 3, '/ :After.\n']
  ] as const)('merges the next line from an empty %s slot with Delete', async (
    _kind,
    source,
    caret,
    expected
  ) => {
    const initialState = createInitialEditorState(source)
    const selectedState = applySelectedSourceRange(
      initialState,
      createCollapsedSourceRange({
        source,
        mainFilePath: initialState.workspace.mainFilePath,
        offset: caret
      })
    )
    const harness = createHarnessFromState(selectedState)

    expect(harness.commands.delete('delete')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(expected)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe(source)
  })

  test('undo and redo each publish one canonical revision for recompilation', async () => {
    const harness = createHarness('Main')

    expect(harness.commands.insertText(' text')?.status).toBe('applied')
    const inserted = harness.flush()
    const insertedKey = createEditorCompileRequestKey(inserted)
    expect(inserted.workspace.sourceRevision).toBe(1)

    expect(await harness.runtime.repository.undo('/untitled/main.typ')).toMatchObject({
      status: 'applied'
    })
    const undone = harness.flush()
    expect(readWorkspaceMainSource(undone.workspace)).toBe('Main')
    expect(undone.workspace.sourceRevision).toBe(2)
    expect(createEditorCompileRequestKey(undone)).not.toBe(insertedKey)

    expect(await harness.runtime.repository.redo('/untitled/main.typ')).toMatchObject({
      status: 'applied'
    })
    const redone = harness.flush()
    expect(readWorkspaceMainSource(redone.workspace)).toBe('Main text')
    expect(redone.workspace.sourceRevision).toBe(3)
    expect(createEditorCompileRequestKey(redone)).not.toBe(
      createEditorCompileRequestKey(undone)
    )
  })

  test('keeps IME preedit transient and commits one standalone canonical action', async () => {
    const harness = createHarness('中A文')

    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('输入')
    const previewed = harness.flush()

    expect(readWorkspaceMainSource(previewed.workspace)).toBe('中A文')
    expect(harness.runtime.repository.getSnapshot().revision).toBe(0)
    expect(previewed.documentComposition?.draftSource).toBe('中A文输入')
    expect(createEditorCompileWorkspace(previewed).files['/untitled/main.typ']?.contents)
      .toBe('中A文输入')

    harness.commands.updateComposition('输入')
    expect(harness.flush()).toBe(previewed)

    expect(harness.commands.commitComposition('输入')?.status).toBe('applied')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('中A文输入')
    expect(harness.getState().documentComposition).toBeNull()
    expect(harness.runtime.repository.getSnapshot().revision).toBe(1)

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('中A文')
  })

  test('restores and rebases inline markup projection across Document IME', () => {
    const source = '*bold*'
    let state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const contentRange = sourceRange(filePath, 1, 5)
    const markup: DocumentInlineMarkup = {
      kind: 'strong',
      range: sourceRange(filePath, 0, 6),
      openingMarkerRange: sourceRange(filePath, 0, 1),
      contentRange,
      closingMarkerRange: sourceRange(filePath, 5, 6)
    }
    state = applySelectedSourceRange(
      state,
      createCollapsedSourceRange({
        source,
        mainFilePath: filePath,
        offset: 3
      })
    )
    state = applyDocumentInlineMarkupTargetProjection(state, {
      kind: 'text',
      range: contentRange,
      inlineMarkups: [markup]
    })
    const originalProjection = state.documentInlineMarkupProjection
    const harness = createHarnessFromState(state)

    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('中')
    const previewed = harness.flush()
    expect(previewed.documentInlineMarkupProjection).toBeNull()
    expect(
      previewed.documentComposition?.originalDocumentInlineMarkupProjection
    ).toEqual(originalProjection)

    harness.commands.cancelComposition()
    expect(harness.flush().documentInlineMarkupProjection).toEqual(
      originalProjection
    )

    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('中')
    harness.flush()
    expect(harness.commands.commitComposition('中')?.status).toBe('applied')
    const committed = harness.flush()

    expect(readWorkspaceMainSource(committed.workspace)).toBe('*bo中ld*')
    expect(committed.documentComposition).toBeNull()
    expect(committed.documentInlineMarkupProjection?.sourceRevision).toBe(
      committed.workspace.sourceRevision
    )
    expect(
      createEditorCompileWorkspace(committed).files[filePath]?.contents
    ).toBe('\\**bo中ld*\\*')
  })

  test('suspends a placeholder anchor while Document IME preedit owns feedback', async () => {
    const initialState = createInitialLoadingEditorState('')
    const originalAnchor = initialState.documentAnchor
    const originalCompileKey = createEditorCompileRequestKey(initialState)
    const harness = createHarnessFromState(initialState)

    expect(originalAnchor).not.toBeNull()
    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('中文')
    const previewed = harness.flush()

    expect(readWorkspaceMainSource(previewed.workspace)).toBe('')
    expect(previewed.documentAnchor).toBeNull()
    expect(previewed.documentComposition?.originalDocumentAnchor).toEqual(originalAnchor)
    expect(createEditorCompileWorkspace(previewed).files['/untitled/main.typ']?.contents)
      .toBe('中文')
    expect(createEditorCompileRequestKey(previewed)).not.toBe(originalCompileKey)
    expect(inspectDocumentFeedbackInvariant(previewed)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'text-caret', projection: 'pending' }
    })

    harness.commands.cancelComposition()
    const cancelled = harness.flush()

    expect(cancelled.documentComposition).toBeNull()
    expect(cancelled.documentAnchor).toEqual(originalAnchor)
    expect(createEditorCompileWorkspace(cancelled).files['/untitled/main.typ']?.contents)
      .toBe('\u00A0')
    expect(createEditorCompileRequestKey(cancelled)).toBe(originalCompileKey)

    expect(harness.commands.beginComposition()).toBe(true)
    harness.commands.updateComposition('中文')
    harness.flush()
    expect(harness.commands.commitComposition('中文')?.status).toBe('applied')
    const committed = harness.flush()

    expect(readWorkspaceMainSource(committed.workspace)).toBe('中文')
    expect(committed.documentComposition).toBeNull()
    expect(committed.documentAnchor).toBeNull()
    expect(createEditorCompileWorkspace(committed).files['/untitled/main.typ']?.contents)
      .toBe('中文')

    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(readWorkspaceMainSource(harness.flush().workspace)).toBe('')
  })

  test('cancels IME preedit without changing canonical source or history', async () => {
    const harness = createHarness('Main')

    harness.commands.beginComposition()
    harness.commands.updateComposition('候选')
    harness.flush()
    harness.commands.cancelComposition()

    expect(harness.flush().documentComposition).toBeNull()
    expect(readWorkspaceMainSource(harness.getState().workspace)).toBe('Main')
    expect(harness.runtime.repository.getSnapshot().revision).toBe(0)
    expect(await harness.runtime.repository.undo('/untitled/main.typ')).toMatchObject({
      status: 'noop'
    })
  })

  test('keeps the latest rendered preedit visible but stale until canonical recovery', () => {
    const harness = createHarness('Main')

    harness.commands.beginComposition()
    harness.commands.updateComposition('候选')
    const previewed = harness.flush()
    const draftRendered = applyRenderedSvgPages(previewed, [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>候选</text></svg>'
    }])
    harness.setState(draftRendered)

    harness.commands.cancelComposition()
    const cancelled = harness.flush()

    expect(cancelled.workspace.renderGeneration).toBe(
      draftRendered.workspace.renderGeneration
    )
    expect(cancelled.preview).toBe(draftRendered.preview)
    expect(cancelled.preview.snapshot.sourceRevision).toBe(
      cancelled.workspace.sourceRevision + 1
    )
    expect(cancelled.compileStatus).toBe('compiling')
    expect(readWorkspaceMainSource(cancelled.workspace)).toBe('Main')
  })
})

function sourceRange(
  filePath: string,
  start: number,
  end: number
): SourceRange {
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
