import { expect, test, vi } from 'vitest'
import { createBrowserLifecycle } from '../src/lifecycle'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

test('host reads use synchronous canonical state before observer notifications catch up', () => {
  vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', new EventTarget())
  const lifecycle = createBrowserLifecycle(() => undefined)
  try {
    const observed: PersistedWorkspaceRecord = { rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
      activeSourceFilePath: '/workspace/main.typ', resources: {}, files: { '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'Before' } } }
    lifecycle.api.updateWorkspaceState!(observed, 0); lifecycle.acceptSaved(observed)
    let current = structuredClone(observed)
    let sourceRevision = 0
    lifecycle.api.onReadWorkspace!(() => ({ workspace: current, sourceRevision }))
    current.files['/workspace/main.typ'].contents = 'The latest synchronous keystroke'
    sourceRevision += 1
    expect(lifecycle.snapshot()!.files['/workspace/main.typ'].contents).toBe('The latest synchronous keystroke')
    expect(lifecycle.sourceIdentity()).toEqual({ rootPath: '/workspace', sourceRevision: 1 })
    expect(lifecycle.hasPendingChanges()).toBe(true)
    lifecycle.snapshot()!.files['/workspace/main.typ'].contents = 'A caller cannot mutate canonical source'
    expect(current.files['/workspace/main.typ'].contents).toBe('The latest synchronous keystroke')
    current = { ...current, rootPath: '/next', mainFilePath: null, activeSourceFilePath: null, files: {} }
    expect(lifecycle.identity()).toEqual({ rootPath: '/next', mainFilePath: null })
    expect(lifecycle.location()).toEqual({ rootPath: '/next', mainFilePath: null, activeSourceFilePath: null })
  } finally { lifecycle.dispose(); vi.unstubAllGlobals() }
})
