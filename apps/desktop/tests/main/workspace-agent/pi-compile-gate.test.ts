import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import type { TylinaMcpRendererControl } from '../../../src/main/workspace-agent/tylina-mcp-renderer-control'
import { createDesktopPiCompileGate } from '../../../src/main/workspace-agent/pi-compile-gate'
import type { DocumentIntelligenceService } from '../../../src/main/document-intelligence/service'

test('native Pi candidate uses canonical overlay and exact source revision, never edits persisted files', async () => {
  const cwd = join(tmpdir(), 'tylina-native-compile-gate')
  let revision = 7
  const renderer = { request: vi.fn(async (request: { kind: string }) => {
    if (request.kind === 'get-current-main-file') return { kind: request.kind, mainFile: 'main.typ' }
    if (request.kind === 'get-editor-context') return { kind: request.kind, context: { revision } }
    if (request.kind === 'get-workspace-snapshot') return { kind: request.kind, snapshot: {
      mainFile: 'main.typ', sourceRevision: revision, files: { 'main.typ': '= Original' },
      sourceFileCount: 1, resourceFileCount: 0, resources: {}
    } }
    throw new Error('Unexpected renderer request')
  }) } as unknown as TylinaMcpRendererControl
  const validateWorkspace = vi.fn<DocumentIntelligenceService['validateWorkspace']>(async () => ({ valid: true }))
  const admit = createDesktopPiCompileGate({ cwd, workspaceIdentityPath: cwd, renderer, intelligence: { validateWorkspace } })
  await expect(admit({ filePath: 'main.typ', content: '= Candidate' })).resolves.toEqual({ compileCheck: 'passed', expectedSourceRevision: 7 })
  const candidate = validateWorkspace.mock.calls[0][0].workspace
  expect(Object.values(candidate.files).map(file => file.contents)).toEqual(['= Candidate'])
  validateWorkspace.mockResolvedValueOnce({ valid: false, error: 'Invalid Typst' })
  await expect(admit({ filePath: 'main.typ', content: 'Broken' })).rejects.toThrow('Invalid Typst')
  validateWorkspace.mockImplementationOnce(async () => { revision++; return { valid: true } })
  await expect(admit({ filePath: 'main.typ', content: '= Stale' })).rejects.toThrow('workspace changed')
  await expect(admit({ filePath: '../outside.typ', content: 'Not allowed' })).rejects.toThrow('workspace-relative')
  await expect(admit({ filePath: 'main.typ', content: null })).rejects.toThrow('deletion preflight')
})
