// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  applySelectedSourceRange,
  createInitialEditorState
} from '../../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../../src/renderer/src/editor/state'
import { createCollapsedSourceRange } from '../../../../src/renderer/src/editor/source-text'
import { DocumentSourceCommands } from '../../../../src/renderer/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceChange } from '../../../../src/renderer/src/editor/source-repository/editor-state-projection'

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
    }
  }
}

describe('DocumentSourceCommands', () => {
  test('accepts every same-task character without waiting for React projection', () => {
    const harness = createHarness()

    for (const character of 'test') {
      expect(harness.commands.insertText(character)?.status).toBe('applied')
    }

    expect(harness.getState().source).toBe('Main')
    expect(harness.runtime.repository.getSnapshot().revision).toBe(4)
    expect(harness.flush().source).toBe('Maintest')
    expect(harness.getState().selectedSourceRange?.start.offset).toBe(8)
  })

  test('keeps renderer marker characters as plain source input without line-prefix guesses', () => {
    const harness = createHarness('')

    harness.commands.insertText('=')

    expect(harness.flush().source).toBe('=')
  })

  test('uses Unicode source boundaries for consecutive deletion', async () => {
    const harness = createHarness('中😀文')

    harness.commands.delete('backspace')
    harness.commands.delete('backspace')

    expect(harness.flush().source).toBe('中')
    await harness.runtime.repository.undo('/untitled/main.typ')
    expect(harness.flush().source).toBe('中😀文')
  })
})
