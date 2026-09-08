import { expect, test, vi } from 'vitest'
import { captureTemplateInsertion } from '../../../../../packages/editor/src/templates/insertion'
import { createInitialEditorState, createSourceRangeForSelection } from '../../../../../packages/editor/src/editor/state'
import type { TemplateCatalogPackage, TemplateGalleryApi } from '@tylina/editor-host/template-gallery'

for (const stage of ['download', 'validation']) {
  test.each(['edit', 'selection', 'cancel', 'workspace'])(`rejects %s during template ${stage}`, async (change) => {
    let state = createInitialEditorState('Old')
    let snapshot = { id: 'current', rootPath: state.workspace.rootPath, mainFilePath: state.workspace.mainFilePath,
      revision: 0, sourceRevision: 0, folders: [], resources: new Map(), files: new Map([[state.workspace.mainFilePath, {
        path: state.workspace.mainFilePath, version: 1, modelVersion: 1, text: { getText: () => 'Old' }
      }]]) }
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const apply = vi.fn()
    const repository = { getSnapshot: () => snapshot, hasActiveComposition: () => false, applyWorkspaceTextEdit: apply }
    let activeRepository = repository
    const prepareForInsertion = vi.fn(async () => {
      if (stage === 'download') await gate
      return { rootPath: '/prepared', mainFilePath: '/prepared/demo.typ', activeSourceFilePath: '/prepared/demo.typ',
        files: { '/prepared/demo.typ': { path: '/prepared/demo.typ', contents: 'Demo' } }, resources: {} }
    })
    const validateWorkspace = vi.fn(async () => { if (stage === 'validation') await gate; return { valid: true } })
    const controller = new AbortController()
    const operation = captureTemplateInsertion({ repository: () => activeRepository, getState: () => state,
      setState: vi.fn(), provider: { validateWorkspace, prepareSourceEdit: async ({ replacement }: { replacement: string }) => ({ replacement }) }
    } as unknown as Parameters<typeof captureTemplateInsertion>[0])!
    const pending = operation({ prepareForInsertion } as unknown as TemplateGalleryApi, { name: 'Demo' } as TemplateCatalogPackage, controller.signal)
    // Attach before releasing the gate so cancellation cannot produce an unhandled rejection.
    const rejection = expect(pending).rejects.toThrow()
    await vi.waitFor(() => expect(stage === 'download' ? prepareForInsertion : validateWorkspace).toHaveBeenCalledOnce())
    if (change === 'edit') snapshot = { ...snapshot, revision: 1, sourceRevision: 1 }
    if (change === 'selection') state = { ...state, selectedSourceRange: createSourceRangeForSelection({ source: 'Old',
      mainFilePath: state.workspace.mainFilePath, selection: { start: 1, end: 1 } }) }
    if (change === 'cancel') controller.abort()
    if (change === 'workspace') activeRepository = { ...repository }
    release()
    await rejection
    expect(apply).not.toHaveBeenCalled()
  })
}
