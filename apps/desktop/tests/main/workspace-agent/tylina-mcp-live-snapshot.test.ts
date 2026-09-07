import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createDocumentIntelligenceService } from '../../../src/main/document-intelligence/service'
import { createTylinaMcpToolService } from '../../../src/main/workspace-agent/tylina-mcp-tools'

test('a connected editor inspection failure never falls back to a filesystem snapshot', async () => {
  const intelligence = { validateWorkspace: vi.fn(), dispose: vi.fn() }
  const service = createTylinaMcpToolService({ rootPath: '/unavailable-workspace', mainFilePath: '/unavailable-workspace/main.typ',
    intelligence: intelligence as unknown as ReturnType<typeof createDocumentIntelligenceService>,
    appControl: { getWorkspaceSnapshot: async () => { throw new Error('The Agent workspace is no longer open') },
      getCurrentMainFile: async () => ({ kind: 'get-current-main-file', mainFile: 'main.typ' }),
      setMainFile: vi.fn(), exportDocument: vi.fn() } })
  try {
    await expect(service.validateDocument()).rejects.toThrow('The Agent workspace is no longer open')
    expect(intelligence.validateWorkspace).not.toHaveBeenCalled()
  } finally { service.dispose() }
})

test('native inspections compile canonical unsaved main and dependency bytes without saving', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-live-inspection-'))
  const mainFilePath = join(rootPath, 'main.typ')
  await writeFile(mainFilePath, '= Disk heading')
  await writeFile(join(rootPath, 'chapter.typ'), 'Disk dependency')
  await writeFile(join(rootPath, 'data.txt'), 'Disk data')
  const files: Record<string, string> = { 'main.typ': '= Live heading\n#include "chapter.typ"\n#assert(read("data.txt") == "Live data")',
    'chapter.typ': '#missing-function()' }
  const getWorkspaceSnapshot = vi.fn(async () => ({ mainFile: 'main.typ', files: { ...files },
    resources: { 'data.txt': { kind: 'data' as const, contentsBase64: Buffer.from('Live data').toString('base64') } },
    sourceFileCount: 2, resourceFileCount: 1 }))
  const appControl = { getWorkspaceSnapshot,
    getCurrentMainFile: vi.fn(async () => ({ kind: 'get-current-main-file' as const, mainFile: 'main.typ' })),
    setMainFile: vi.fn(), exportDocument: vi.fn(), listTemplates: vi.fn(), inspectTemplate: vi.fn(), materializeTemplate: vi.fn() }
  const intelligence = createDocumentIntelligenceService({
    command: process.env.TYLINA_TEST_SIDECAR ?? join(process.cwd(), '../../target/release/tylina-tinymist'), args: ['--serve']
  })
  const service = createTylinaMcpToolService({ rootPath, mainFilePath, intelligence, appControl })
  try {
    expect(await service.validateDocument()).toMatchObject({ valid: false })
    files['chapter.typ'] = 'Live dependency'
    expect(await service.validateDocument()).toMatchObject({ valid: true })
    expect(await service.documentOutline()).toMatchObject({ valid: true, headings: [{ title: 'Live heading' }] })
    expect(getWorkspaceSnapshot).toHaveBeenCalled()
    expect(await readFile(mainFilePath, 'utf8')).toBe('= Disk heading')
    expect(await readFile(join(rootPath, 'chapter.typ'), 'utf8')).toBe('Disk dependency')
    expect(await readFile(join(rootPath, 'data.txt'), 'utf8')).toBe('Disk data')
  } finally { service.dispose(); await rm(rootPath, { recursive: true, force: true }) }
}, 60_000)
