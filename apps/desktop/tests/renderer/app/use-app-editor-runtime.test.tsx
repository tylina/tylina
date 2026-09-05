// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { useAppEditorRuntime } from '../../../../../packages/editor/src/app/use-app-editor-runtime'
import {
  createInitialEditorStateFromWorkspace,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
let container: HTMLDivElement | null = null
let sourceRuntime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  sourceRuntime?.dispose()
  container?.remove()
  root = null
  container = null
  sourceRuntime = null
})

describe('app editor runtime', () => {
  test('publishes a replaced Folder workspace to synchronous consumers immediately', () => {
    const draft = createEditorState('/drafts/current', '/drafts/current/main.typ', '= Draft')
    const folder = createEditorState(
      '/Users/example/book',
      '/Users/example/book/main.typ',
      '= Folder project'
    )
    sourceRuntime = new EditorSourceRuntime({ workspace: draft.workspace })
    const harnessRef: {
      current: ReturnType<typeof useAppEditorRuntime> | null
    } = { current: null }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    act(() => {
      root?.render(<Harness />)
    })

    act(() => {
      harnessRef.current?.replaceEditorState(folder)
      expect(harnessRef.current?.editorStateRef.current.workspace.rootPath).toBe(
        folder.workspace.rootPath
      )
      expect(harnessRef.current?.editorStateRef.current.workspace.mainFilePath).toBe(
        folder.workspace.mainFilePath
      )
    })
    expect(harnessRef.current?.editorState.workspace.rootPath).toBe(folder.workspace.rootPath)

    function Harness(): null {
      harnessRef.current = useAppEditorRuntime({
        initialEditorState: draft,
        editorSourceRuntime: sourceRuntime!
      })
      return null
    }
  })
})

function createEditorState(
  rootPath: string,
  mainFilePath: string,
  source: string
): EditorState {
  return createInitialEditorStateFromWorkspace(
    createWorkspaceState({
      rootPath,
      mainFilePath,
      files: { [mainFilePath]: source }
    })
  )
}
