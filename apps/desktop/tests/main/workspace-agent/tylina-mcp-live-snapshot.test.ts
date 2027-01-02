import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createDocumentIntelligenceService } from '../../../src/main/document-intelligence/service'
import type { TylinaMcpRendererRequest } from '@tylina/editor-host/tylina-mcp-control'
import { createTylinaMcpAppControlClient, createTylinaMcpAppControlServer } from '../../../src/main/workspace-agent/tylina-mcp-app-control'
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

test('a scoped live connection sees unsaved nested sources and cannot silently reconnect to disk or a reopened workspace', async () => {
  const rootPath = await realpath(await mkdtemp(join(tmpdir(), 'tylina-connected-multipage-')))
  const mainFilePath = join(rootPath, 'main.typ')
  const file = 'sections/results.typ'
  const main = '#include "sections/results.typ"\n'
  const disk = '= Persisted result\n'
  let live = '= Unique unsaved result\n#pagebreak()\nMore unsaved text.'
  let sourceRevision = 3
  const request = vi.fn(async (value: TylinaMcpRendererRequest) => {
    expect(value.workspaceIdentityPath).toBe(rootPath)
    if (value.kind === 'get-current-main-file') {
      return { kind: 'get-current-main-file' as const, mainFile: 'main.typ' }
    }
    expect(value.kind).toBe('get-workspace-snapshot')
    return { kind: 'get-workspace-snapshot' as const, snapshot: {
      mainFile: 'main.typ', sourceRevision,
      files: { 'main.typ': main, [file]: live },
      resources: {}, sourceFileCount: 2, resourceFileCount: 0
    } }
  })
  const control = createTylinaMcpAppControlServer({ rendererControl: { request, dispose: vi.fn() } })
  const services: ReturnType<typeof createTylinaMcpToolService>[] = []
  const serviceFor = (appControl?: ReturnType<typeof createTylinaMcpAppControlClient>) => {
    const service = createTylinaMcpToolService({
      rootPath, mainFilePath, appControl,
      intelligence: createDocumentIntelligenceService({
        command: process.env.TYLINA_TEST_SIDECAR ?? join(process.cwd(), '../../target/release/tylina-tinymist'), args: ['--serve']
      })
    })
    services.push(service)
    return service
  }

  try {
    await mkdir(join(rootPath, 'sections'))
    await writeFile(mainFilePath, main)
    await writeFile(join(rootPath, file), disk)
    const standalone = serviceFor()
    const first = await control.createSession({ rootPath, workspaceIdentityPath: rootPath })
    const connected = serviceFor(createTylinaMcpAppControlClient(first))
    await expect(standalone.renderSummary()).resolves.toMatchObject({ valid: true, pageCount: 1 })
    await expect(standalone.semanticTargets({ file, kinds: ['heading'] })).resolves.toMatchObject({ valid: true, targets: [{ heading: { title: 'Persisted result' } }] })
    await expect(connected.renderSummary()).resolves.toMatchObject({ valid: true, pageCount: 2 })
    await expect(connected.semanticTargets({ file, kinds: ['heading'] })).resolves.toMatchObject({ valid: true, targets: [{ heading: { title: 'Unique unsaved result' } }] })
    expect(await readFile(join(rootPath, file), 'utf8')).toBe(disk)

    control.revokeSession(first.token)
    const count = request.mock.calls.length
    await expect(connected.renderSummary()).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(count)

    // Same path, new owner generation. The old session still cannot read it.
    const reopened = await control.createSession({ rootPath, workspaceIdentityPath: rootPath })
    live = '= Reopened result\n'
    sourceRevision = 0
    await expect(serviceFor(createTylinaMcpAppControlClient(reopened)).semanticTargets({ file, kinds: ['heading'] }))
      .resolves.toMatchObject({ valid: true, targets: [{ heading: { title: 'Reopened result' } }] })
    await expect(connected.semanticTargets({ file, kinds: ['heading'] })).rejects.toThrow()
    expect(await readFile(join(rootPath, file), 'utf8')).toBe(disk)
    expect(await readFile(mainFilePath, 'utf8')).toBe(main)
  } finally {
    for (const service of services) service.dispose()
    await control.dispose()
    await rm(rootPath, { recursive: true, force: true })
  }
}, 60_000)
