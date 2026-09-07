import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import type { TylinaMcpIntelligence, TylinaMcpSnapshotRequest } from '@tylina/agent-tools/ports'

function setup() {
  const controller = new AbortController()
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= Main' } })
  const loadSnapshot = vi.fn(async (_request: TylinaMcpSnapshotRequest) => ({ workspace, mainFileRelativePath: 'main.typ', mainFileSha256: 'hash', sourceFileCount: 1, resourceFileCount: 0 }))
  const validateWorkspace = vi.fn(async () => ({ valid: true }))
  const getCurrentMainFile = vi.fn(async () => ({ kind: 'get-current-main-file' as const, mainFile: 'main.typ' }))
  const service = createTylinaMcpToolService({ rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath,
    sha256: async () => 'hash', loadSnapshot, intelligence: { validateWorkspace } as unknown as TylinaMcpIntelligence,
    appControl: { getCurrentMainFile, setMainFile: vi.fn(), exportDocument: vi.fn() } })
  return { controller, loadSnapshot, validateWorkspace, getCurrentMainFile, registry: createTylinaToolRegistry(service) }
}

test.each([
  ['tylina_validate_document', {}], ['tylina_document_outline', {}], ['tylina_semantic_targets', {}],
  ['tylina_render_summary', {}], ['tylina_render_overview', {}], ['tylina_render_page', { page: 1 }]
] as const)('cancelling the main lookup for %s prevents snapshot loading and compilation', async (name, args) => {
  const { controller, loadSnapshot, validateWorkspace, getCurrentMainFile, registry } = setup()
  getCurrentMainFile.mockImplementationOnce(async () => { controller.abort(new Error('Agent stopped')); return { kind: 'get-current-main-file', mainFile: 'main.typ' } })
  await expect(registry.call(name, args, { signal: controller.signal })).rejects.toThrow('Agent stopped')
  expect(loadSnapshot).not.toHaveBeenCalled(); expect(validateWorkspace).not.toHaveBeenCalled()
})

test('a cancelled validation is not returned as a successful receipt or an invalid-document diagnostic', async () => {
  const { controller, loadSnapshot, validateWorkspace, registry } = setup()
  validateWorkspace.mockImplementationOnce(async () => { controller.abort(new Error('Agent stopped')); return { valid: true } })
  await expect(registry.call('tylina_validate_document', {}, { signal: controller.signal })).rejects.toThrow('Agent stopped')
  expect(loadSnapshot.mock.calls[0]?.[0]).toMatchObject({ signal: controller.signal })
  expect(validateWorkspace).toHaveBeenCalledWith(expect.anything(), controller.signal)
})
