import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import {
  TYLINA_MCP_SOURCE_REVISION_META_KEY,
  type TylinaMcpIntelligence,
  type TylinaMcpSnapshotRequest
} from '@tylina/agent-tools/ports'

function setup() {
  const controller = new AbortController()
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= Main' } })
  const loadSnapshot = vi.fn(async (_request: TylinaMcpSnapshotRequest) => ({
    workspace,
    mainFileRelativePath: 'main.typ',
    sourceRevision: 7,
    sourceFileCount: 1,
    resourceFileCount: 0
  }))
  const validateWorkspace = vi.fn(async () => ({ valid: true }))
  const getCurrentMainFile = vi.fn(async () => ({ kind: 'get-current-main-file' as const, mainFile: 'main.typ' }))
  const service = createTylinaMcpToolService({ rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath,
    loadSnapshot, intelligence: { validateWorkspace } as unknown as TylinaMcpIntelligence,
    appControl: { getCurrentMainFile, setMainFile: vi.fn(), exportDocument: vi.fn() } })
  return { controller, loadSnapshot, validateWorkspace, getCurrentMainFile, registry: createTylinaToolRegistry(service) }
}

test('validation carries canonical revision only in host metadata', async () => {
  const { registry } = setup()
  const result = await registry.call('tylina_validate_document', {})
  expect(result._meta).toEqual({
    [TYLINA_MCP_SOURCE_REVISION_META_KEY]: 7
  })
  expect(result.structuredContent).not.toHaveProperty('sourceRevision')
  expect(result.content).toEqual([{
    type: 'text',
    text: 'Compilation succeeded: main.typ.'
  }])
})

test.each([
  ['tylina_validate_document', {}], ['tylina_evaluate_document', { expression: '1 + 1' }],
  ['tylina_document_outline', {}], ['tylina_semantic_targets', {}],
  ['tylina_render_summary', {}], ['tylina_render_overview', {}], ['tylina_render_page', { page: 1 }]
] as const)('cancelling the main lookup for %s prevents snapshot loading and compilation', async (name, args) => {
  const { controller, loadSnapshot, validateWorkspace, getCurrentMainFile, registry } = setup()
  getCurrentMainFile.mockImplementationOnce(async () => { controller.abort(new Error('Agent stopped')); return { kind: 'get-current-main-file', mainFile: 'main.typ' } })
  await expect(registry.call(name, args, { signal: controller.signal })).rejects.toThrow('Agent stopped')
  expect(loadSnapshot).not.toHaveBeenCalled(); expect(validateWorkspace).not.toHaveBeenCalled()
})

test('document eval uses the canonical snapshot without exposing its internal version', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/project',
    mainFilePath: '/project/main.typ',
    files: { '/project/main.typ': '= Main' }
  })
  const evaluateExpression = vi.fn(async () => ({ value: 4 }))
  const service = createTylinaMcpToolService({
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    loadSnapshot: async () => ({
      workspace,
      mainFileRelativePath: 'main.typ',
      sourceFileCount: 1,
      resourceFileCount: 0
    }),
    intelligence: { evaluateExpression } as unknown as TylinaMcpIntelligence
  })
  const result = await createTylinaToolRegistry(service).call(
    'tylina_evaluate_document',
    { expression: '2 + 2' }
  )

  expect(evaluateExpression).toHaveBeenCalledWith({
    workspace,
    expression: '2 + 2'
  }, undefined)
  expect(result).toMatchObject({
    structuredContent: {
      valid: true,
      mainFile: 'main.typ',
      value: 4
    }
  })
})

test('a cancelled validation is not returned as a successful receipt or an invalid-document diagnostic', async () => {
  const { controller, loadSnapshot, validateWorkspace, registry } = setup()
  validateWorkspace.mockImplementationOnce(async () => { controller.abort(new Error('Agent stopped')); return { valid: true } })
  await expect(registry.call('tylina_validate_document', {}, { signal: controller.signal })).rejects.toThrow('Agent stopped')
  expect(loadSnapshot.mock.calls[0]?.[0]).toMatchObject({ signal: controller.signal })
  expect(validateWorkspace).toHaveBeenCalledWith(expect.anything(), controller.signal)
})
