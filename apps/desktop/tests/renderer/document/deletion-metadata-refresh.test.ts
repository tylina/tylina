// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest'
import { createDocumentDeletionResolver } from '../../../../../packages/editor/src/document/document-deletion-resolution'
import { DocumentCommandQueue } from '../../../../../packages/editor/src/document/document-command-queue'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { projectWorkspaceSourceChange, projectWorkspaceSourceSnapshot } from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import { applyRenderedSvgPages, applySelectedSourceRange, createInitialEditorState } from '../../../../../packages/editor/src/editor/state'

test.each(['permissions', 'text', 'resource', 'selection'] as const)(
  'pending deletion across %s refresh retains content and selection guards', async kind => {
    const initial = applyRenderedSvgPages(createInitialEditorState('x'), [{ pageIndex: 0,
      pageSize: { width: 100, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />' }])
    const filePath = initial.workspace.mainFilePath
    const range = (offset: number) => ({ filePath,
      start: { path: filePath, offset, line: 0, column: offset },
      end: { path: filePath, offset, line: 0, column: offset } })
    const stateRef = { current: applySelectedSourceRange(initial, range(1)) }
    const runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    runtime.setChangeHandler(change => { stateRef.current = projectWorkspaceSourceChange(stateRef.current, change) })
    const commands = new DocumentSourceCommands({ repository: () => runtime.repository,
      getState: () => stateRef.current, setState: update => { stateRef.current = update(stateRef.current) } })
    const queue = new DocumentCommandQueue(queueMicrotask)
    let finish!: (value: { valid: boolean }) => void
    const validateWorkspace = vi.fn(() => new Promise<{ valid: boolean }>(resolve => { finish = resolve }))
    const cancel = vi.fn((reason?: 'dependency-failed' | 'source-lens') => queue.cancelPending(reason))
    const remove = createDocumentDeletionResolver({
      documentIntelligence: { documentTargetForSourceOffset: vi.fn().mockResolvedValue(null),
        prepareSourceEdit: vi.fn(), renderedPositionsForSourceOffset: vi.fn(),
        renderedSelectionBoxesForSourceRange: vi.fn(), validateWorkspace },
      editorStateRef: stateRef, sourceCommands: commands, hasSourceLens: () => false,
      openSourceLensDraft: vi.fn(), enqueueDocumentCommand: queue.enqueue.bind(queue),
      cancelPendingDocumentCommands: cancel, cancelDocumentCommandForSourceLens: () => false,
      updateEditorStateSynchronously: update => { stateRef.current = update(stateRef.current) }
    })
    try {
      remove('backspace')
      await vi.waitFor(() => expect(validateWorkspace).toHaveBeenCalledOnce())
      const before = runtime.repository.getSnapshot()
      if (kind === 'selection') stateRef.current = applySelectedSourceRange(stateRef.current, range(0))
      else {
        runtime.syncWorkspace({ ...stateRef.current.workspace,
          entryModes: { [filePath]: 0o600 },
          ...(kind === 'text' ? { files: { [filePath]: { path: filePath, contents: 'xy' } } } : {}),
          ...(kind === 'resource' ? { resources: { '/untitled/data.bin': {
            path: '/untitled/data.bin', kind: 'other', contentsBase64: 'AA==' } } } : {})
        }, { history: 'external' })
        commands.reset()
        stateRef.current = projectWorkspaceSourceSnapshot(stateRef.current, runtime.repository.getSnapshot())
      }
      finish({ valid: true })
      await vi.waitFor(() => expect(queue.isPending()).toBe(false))
      expect(runtime.repository.getModel(filePath).getValue()).toBe(kind === 'permissions' ? '' : kind === 'text' ? 'xy' : 'x')
      if (kind === 'permissions') {
        expect(cancel).not.toHaveBeenCalled()
        expect(runtime.repository.getSnapshot().revision).toBeGreaterThan(before.revision)
        expect((await runtime.repository.undo(filePath)).status).toBe('applied')
        expect(runtime.repository.getModel(filePath).getValue()).toBe('x')
        expect(runtime.repository.getSnapshot().entryModes?.[filePath]).toBe(0o600)
      } else expect(cancel).toHaveBeenCalledWith('dependency-failed')
    } finally { runtime.dispose() }
  }
)
