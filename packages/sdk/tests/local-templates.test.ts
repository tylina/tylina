import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, vi } from 'vitest'
import { openTylinaWorkspace } from '@tylina/sdk/local'
import { materializeLocalTemplate } from '@tylina/sdk/local-template-files'
import { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

test('template publication preserves conflicts, reuses identical files and never changes main implicitly', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-template-files-')))
  const root = join(directory, 'workspace'), source = join(directory, 'template')
  await mkdir(root); await mkdir(source)
  await writeFile(join(root, 'main.typ'), 'Human edits')
  await writeFile(join(source, 'main.typ'), '= Template')
  await writeFile(join(source, 'image.dat'), new Uint8Array([0, 255, 42]))
  await mkdir(join(source, 'assets'))
  await writeFile(join(source, 'assets/caption.txt'), 'Caption')
  await writeFile(join(root, 'assets'), 'A user file occupies the directory name')
  const files = createNodeWorkspaceFileCommands(root)
  const template = { source: 'typst-universe', spec: '@preview/example:1.0.0', name: 'example', version: '1.0.0',
    template: { path: 'template', entrypoint: 'main.typ' } } as TemplateCatalogPackage
  const resolved = { packageRootPath: source, templateRootPath: source, entryPath: 'main.typ' }
  try {
    await expect(materializeLocalTemplate(root, files, template, resolved, '.')).rejects.toThrow('conflicts')
    expect(await readFile(join(root, 'main.typ'), 'utf8')).toBe('Human edits')
    await expect(readFile(join(root, 'image.dat'))).rejects.toMatchObject({ code: 'ENOENT' })
    const created = await materializeLocalTemplate(root, files, template, resolved)
    expect(created).toMatchObject({ available: true, relocated: true, entrypoint: 'templates/example/main.typ', avoidedConflicts: ['assets/caption.txt', 'main.typ'] })
    expect((await materializeLocalTemplate(root, files, template, resolved)).createdFiles).toEqual([])
    expect(await readFile(join(root, 'templates/example/image.dat'))).toEqual(Buffer.from([0, 255, 42]))
    await expect(materializeLocalTemplate(root, files, template, resolved, 'cancelled', AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    await expect(readFile(join(root, 'cancelled/main.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await files.close(); await rm(directory, { recursive: true, force: true }) }
})

test('template discovery cancels the actual catalog fetch and a later command can retry', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-template-cancel-')))
  let fetched!: () => void, aborted = false
  const started = new Promise<void>((resolve) => { fetched = resolve })
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_, init) => {
    fetched()
    return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => {
      aborted = true; reject(init!.signal!.reason)
    }, { once: true }))
  }).mockResolvedValueOnce(new Response('[]'))
  const commands = await openTylinaWorkspace({ workspace: root, skillsRoot: null,
    runtime: { sidecar: { command: 'unused', args: [] }, lsp: { command: 'unused', args: [] } } })
  try {
    const controller = new AbortController()
    const pending = commands.execute('template.list', {}, { signal: controller.signal })
    await started; controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(aborted).toBe(true)
    expect(await commands.query('template.list')).toMatchObject({ available: true, templates: [] })
  } finally { fetch.mockRestore(); await commands.close(); await rm(root, { recursive: true, force: true }) }
})

const smoke = process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1' ? test : test.skip
smoke('standalone commands inspect and create an Aurora theme, then compile and render through real Tinymist', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-template-smoke-'))), repository = resolve('../..')
  const commands = await openTylinaWorkspace({ workspace: root,
    skillsRoot: join(repository, 'integrations/tylina-skill/skills'),
    templatePreviewsRoot: join(repository, 'integrations/tylina-skill/resources/template-previews'),
    runtime: { sidecar: { command: join(repository, `artifacts/native/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['--serve'] },
      lsp: { command: join(repository, `artifacts/native/tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['lsp'] } } })
  try {
    const list = await commands.query<{ templates: { spec: string }[] }>('template.list', { query: 'aurora borealis', category: 'rich' })
    expect(list.templates).toHaveLength(1)
    const spec = list.templates[0].spec
    const inspect = await commands.query('template.inspect', { spec, include: ['documentation', 'entrypoint', 'files', 'thumbnail'] })
    expect(inspect.available).toBe(true)
    const created = await commands.query<{ entrypoint: string }>('template.create', { spec })
    expect((await commands.query('workspace.info')).mainFile).toBeNull()
    await commands.query('document.setMain', { file: created.entrypoint })
    expect((await commands.query('document.validate')).valid).toBe(true)
    const page = await commands.execute('render.page', { page: 1, ppi: 72 })
    expect(page.content.some((content) => content.type === 'image')).toBe(true)
    const output = await commands.query<{ paths: string[] }>('document.export', { format: 'pdf', destination: 'slides.pdf' })
    expect((await readFile(join(root, output.paths[0]))).subarray(0, 5).toString()).toBe('%PDF-')
  } finally { await commands.close(); await rm(root, { recursive: true, force: true }) }
}, 90_000)
