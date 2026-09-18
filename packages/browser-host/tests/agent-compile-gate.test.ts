import { expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { TylinaMcpIntelligence } from '@tylina/agent-tools/ports'

import { createBrowserAgentCompileGate } from '../src/agent/compile-gate'
import type { createAgentWorkspace } from '../src/agent/workspace'

function setup(validations: boolean[]) {
  const rootPath = '/workspace'
  const workspace: PersistedWorkspaceRecord = {
    rootPath,
    rootAccess: 'memory',
    mainFilePath: '/workspace/main.typ',
    activeSourceFilePath: '/workspace/main.typ',
    filePaths: ['/workspace/main.typ'],
    files: {
      '/workspace/main.typ': {
        path: '/workspace/main.typ',
        contents: '= Valid\n'
      }
    },
    resources: {}
  }
  const validateWorkspace = vi.fn(async (request: {
    workspace: import('@tylina/document-intelligence').WorkspaceState
  }) => ({
    valid: validations.shift() ?? true,
    diagnostics: [{
      severity: 'error' as const,
      message: 'expected expression',
      hints: ['close the delimiter'],
      range: {
        filePath: request.workspace.mainFilePath,
        start: { offset: 2, line: 3, column: 4 },
        end: { offset: 3, line: 3, column: 5 }
      }
    }]
  }))
  const owner = {
    snapshot: () => structuredClone(workspace),
    sourceIdentity: () => ({ rootPath, sourceRevision: 4 })
  } as unknown as ReturnType<typeof createAgentWorkspace>
  const validate = createBrowserAgentCompileGate({
    rootPath,
    workspace: owner,
    intelligence: { validateWorkspace } as unknown as TylinaMcpIntelligence
  })
  return { validate, validateWorkspace }
}

test('rejects a candidate compile failure when the canonical baseline is valid', async () => {
  const { validate, validateWorkspace } = setup([false, true])
  await expect(validate({ filePath: 'main.typ', content: '= #broken(' }))
    .rejects.toThrow(/main\.typ:4:5: expected expression \(close the delimiter\)/)
  expect(validateWorkspace).toHaveBeenCalledTimes(2)
  expect(validateWorkspace.mock.calls[0][0].workspace.files['/workspace/main.typ'].contents)
    .toBe('= #broken(')
  expect(validateWorkspace.mock.calls[1][0].workspace.files['/workspace/main.typ'].contents)
    .toBe('= Valid\n')
})

test('guards a mainless mutation with the captured canonical source revision', async () => {
  const rootPath = '/workspace'
  const owner = {
    snapshot: () => ({
      rootPath,
      rootAccess: 'memory',
      mainFilePath: null,
      activeSourceFilePath: null,
      filePaths: [],
      files: {},
      resources: {}
    }),
    sourceIdentity: () => ({ rootPath, sourceRevision: 9 })
  } as unknown as ReturnType<typeof createAgentWorkspace>
  const validateWorkspace = vi.fn()
  const validate = createBrowserAgentCompileGate({
    rootPath,
    workspace: owner,
    intelligence: { validateWorkspace } as unknown as TylinaMcpIntelligence
  })

  await expect(validate({ filePath: 'draft.typ', content: '= Draft' })).resolves.toEqual({
    compileCheck: 'unavailable-no-main',
    expectedSourceRevision: 9
  })
  expect(validateWorkspace).not.toHaveBeenCalled()
})

test('requires the explicit intermediate-error opt-in when baseline and candidate both fail', async () => {
  const { validate, validateWorkspace } = setup([false, false])
  await expect(validate({ filePath: 'main.typ', content: '= #still-broken(' }))
    .rejects.toThrow('current main document already fails to compile')
  expect(validateWorkspace).toHaveBeenCalledTimes(2)
})

test('admits a complete one-step repair and reports a passed preflight', async () => {
  const { validate, validateWorkspace } = setup([true])
  await expect(validate({ filePath: 'main.typ', content: '= Repaired\n' }))
    .resolves.toEqual({ compileCheck: 'passed', expectedSourceRevision: 4 })
  expect(validateWorkspace).toHaveBeenCalledTimes(1)
})
