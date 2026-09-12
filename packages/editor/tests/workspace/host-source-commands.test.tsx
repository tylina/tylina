// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { EditorHostProvider } from '../../src/app/editor-host'
import { useWorkspaceViewCommands } from '../../src/workspace/use-workspace-view-commands'
import { useEditorHistoryCommand } from '../../src/app/use-editor-history-command'
import { createInitialEditorState } from '../../src/editor/state'
import type { EditorSourceRuntime } from '../../src/editor/source-repository/editor-source-runtime'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: ReturnType<typeof createRoot> | undefined
afterEach(() => { act(() => root?.unmount()); document.body.replaceChildren(); window.localStorage.clear() })
function mount(node: React.ReactNode) { const container = document.createElement('div'); document.body.append(container); root = createRoot(container); act(() => root!.render(node)) }

test('host Source opens alongside Document and does not enable the embedded Split', () => {
  const open = vi.fn()
  let view!: ReturnType<typeof useWorkspaceViewCommands>
  let mode: string
  function Harness() {
    const [state, setEditorState] = useState(() => createInitialEditorState('Hello'))
    mode = state.mode
    view = useWorkspaceViewCommands({ applicationMenu: undefined, setEditorState })
    return null
  }
  mount(<EditorHostProvider host={{ sourceNavigation: { open } }}><Harness /></EditorHostProvider>)
  act(() => view.openSplitViewForRecovery())
  expect(open).toHaveBeenCalledWith({})
  expect(mode!).toBe('document')
  expect(view.isWorkspaceSidebarCollapsed).toBe(true)
})

test('canonical undo belongs to the host while Lens drafts retain their local undo', () => {
  const run = vi.fn(), undo = vi.fn(), requestSourceLensHistory = vi.fn()
  const state = { current: createInitialEditorState('Hello') }
  const lens = { current: null as unknown }
  const runtime = { current: { repository: { undo, hasActiveComposition: () => false } } as unknown as EditorSourceRuntime }
  let history!: ReturnType<typeof useEditorHistoryCommand>
  function Harness() {
    history = useEditorHistoryCommand({ tableEditor: { isOpen: false, undo: vi.fn(), redo: vi.fn() },
      sourceLensDraftRef: lens, requestSourceLensHistory, editorStateRef: state, editorSourceRuntimeRef: runtime })
    return null
  }
  mount(<EditorHostProvider host={{ sourceHistory: { run } }}><Harness /></EditorHostProvider>)
  act(() => history('undo'))
  expect(run).toHaveBeenCalledWith('undo', state.current.workspace.mainFilePath)
  expect(undo).not.toHaveBeenCalled()
  lens.current = {}
  act(() => history('undo'))
  expect(requestSourceLensHistory).toHaveBeenCalledWith('undo')
  expect(run).toHaveBeenCalledTimes(1)
})
