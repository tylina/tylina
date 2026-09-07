import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import type { DocumentIntelligenceService } from '../../../src/main/document-intelligence/service'
import { createTylinaMcpToolService } from '../../../src/main/workspace-agent/tylina-mcp-tools'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'

for (const operation of ['main', 'export'] as const) {
  test(`cancelling ${operation} preparation never dispatches the mutation`, async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mutation-cancel-'))
    const controller = new AbortController()
    const cancel = () => controller.abort(new Error('Agent cancelled'))
    const setMainFile = vi.fn(async () => ({ kind: 'set-main-file' as const, mainFile: 'main.typ', previousMainFile: null }))
    const exportDocument = vi.fn(async () => ({ kind: 'export-document' as const, format: 'pdf' as const, paths: ['out.pdf'] }))
    try {
      await writeFile(join(rootPath, 'main.typ'), '= Document\n')
      const service = createTylinaMcpToolService({ rootPath, mainFilePath: join(rootPath, 'main.typ'),
        intelligence: { validateWorkspace: async () => { cancel(); return { valid: true } } } as unknown as DocumentIntelligenceService,
        appControl: {
          getCurrentMainFile: async () => { cancel(); return { kind: 'get-current-main-file', mainFile: 'main.typ' } },
          setMainFile, exportDocument,
        },
      })
      const registry = createTylinaToolRegistry(service)
      const result = registry.call(operation === 'main' ? 'tylina_set_main_file' : 'tylina_export_document',
        operation === 'main' ? { file: 'main.typ' } : { format: 'pdf', destination: 'out.pdf' }, { signal: controller.signal })
      await expect(result).rejects.toThrow('Agent cancelled')
      expect(setMainFile).not.toHaveBeenCalled()
      expect(exportDocument).not.toHaveBeenCalled()
    } finally { await rm(rootPath, { recursive: true, force: true }) }
  })
}
