import { mkdtemp, mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { expect, test } from 'vitest'
import { createNodeWorkspaceFileCommands, WorkspaceVersionConflict } from '@tylina/node-runtime/workspace'
import { openTylinaWorkspace } from '@tylina/sdk/local'

const smoke = process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1' ? test : test.skip
smoke('standalone SDK validates, renders and exports a real workspace edited through host file I/O', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-local-commands-')))
  const repository = resolve('../..')
  await mkdir(join(root, 'chapters'))
  await writeFile(join(root, 'main.typ'), '= Local Agent\n\n#include "chapters/body.typ"')
  await writeFile(join(root, 'chapters/body.typ'), 'Original body.')
  const unused = await open(join(root, 'unused.bin'), 'w'); await unused.truncate(256 * 1024 * 1024); await unused.close()
  const files = createNodeWorkspaceFileCommands(root)
  const commands = await openTylinaWorkspace({ workspace: root, mainFile: 'main.typ',
    runtime: { sidecar: { command: join(repository, `artifacts/native/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['--serve'] },
      lsp: { command: join(repository, `artifacts/native/tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['lsp'] } },
    skillsRoot: join(repository, 'integrations/tylina-skill/skills') })
  try {
    expect((await commands.describe()).tool.name).toBe('tylina')
    expect((await commands.describe()).instructions).toContain('standalone disk workspace')
    const help = await commands.query<{ commands: { command: string }[] }>('help')
    expect(help.commands.map(({ command }) => command)).toContain('document.export')
    expect(help.commands.map(({ command }) => command)).not.toContain('editor.state')
    expect((await commands.query('workspace.info')).mainFile).toBe('main.typ')
    expect((await commands.query('document.validate')).valid).toBe(true)
    expect(await commands.query('document.eval', {
      expression: 'query(heading).map(it => it.body)'
    })).toMatchObject({
      valid: true,
      mainFile: 'main.typ',
      value: [{ func: 'text', text: 'Local Agent' }]
    })
    const file = await files.read('chapters/body.typ')
    const edit = await files.writeText('chapters/body.typ', 'Written through host file I/O.', file.sha256)
    expect(edit).toMatchObject({ applied: true, saved: true })
    await expect(files.writeText('chapters/body.typ', 'Stale edit', file.sha256))
      .rejects.toBeInstanceOf(WorkspaceVersionConflict)
    expect((await commands.query('document.validate')).valid).toBe(true)
    const page = await commands.execute('render.page', { page: 1, ppi: 72 })
    expect(page.content.some((content) => content.type === 'image' && content.mimeType === 'image/png')).toBe(true)
    for (const format of ['pdf', 'png', 'svg', 'pptx-visual', 'pptx-editable']) {
      const singleFile = format === 'pdf' || format.startsWith('pptx-')
      const exported = await commands.query<{ paths: string[] }>('document.export', {
        format,
        destination: singleFile
          ? format === 'pdf'
            ? 'exports/document.pdf'
            : `exports/document-${format.slice('pptx-'.length)}.pptx`
          : `exports/${format}`,
        ppi: 72
      })
      const bytes = await readFile(join(root, exported.paths[0]))
      if (format === 'pdf') expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
      else if (format === 'png') expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
      else if (format === 'svg') expect(bytes.toString()).toContain('<svg')
      else expect(bytes.subarray(0, 4).toString('hex')).toBe('504b0304')
    }
    await expect(commands.query('document.export', { format: 'pdf', destination: 'exports/document.pdf' })).rejects.toThrow('already exists')
    const catalog = await commands.query('skill.list')
    expect(catalog.skills).toContainEqual({ id: 'typst-authoring', path: 'typst-authoring/SKILL.md' })
    expect(await readFile(join(repository, 'integrations/tylina-skill/skills/typst-authoring/SKILL.md'), 'utf8'))
      .toContain('name: typst-authoring')
    await files.writeText('next.typ', '= Another main', null)
    await commands.query('document.setMain', { file: 'next.typ' })
    expect((await commands.query('workspace.info')).mainFile).toBe('next.typ')
    expect((await commands.query('document.outline')).headings).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Another main' })]))
    expect(await readFile(join(root, 'chapters/body.typ'), 'utf8')).toBe('Written through host file I/O.')
  } finally { await commands.close(); await files.close(); await rm(root, { recursive: true, force: true }) }
  await expect(commands.query('workspace.info')).rejects.toMatchObject({ name: 'AbortError' })
}, 30_000)

smoke('an empty standalone workspace can create a main and recover after an owned compilation is cancelled', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-local-empty-')))
  const repository = resolve('../..')
  const files = createNodeWorkspaceFileCommands(root)
  const commands = await openTylinaWorkspace({ workspace: root, skillsRoot: null,
    runtime: { sidecar: { command: join(repository, `artifacts/native/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['--serve'] },
      lsp: { command: join(repository, `artifacts/native/tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['lsp'] } } })
  try {
    expect((await commands.query('workspace.info')).mainFile).toBeNull()
    expect((await commands.execute('document.validate')).structuredContent).toMatchObject({ valid: false, mainFile: null })
    await files.writeText('main.typ', '= Initial', null)
    await commands.query('document.setMain', { file: 'main.typ' })
    let file = await files.read('main.typ')
    await files.writeText('main.typ', '#lorem(500000)', file.sha256)
    const controller = new AbortController()
    const pending = commands.execute('render.page', { page: 1 }, { signal: controller.signal })
    const cancel = setTimeout(() => controller.abort(), 50)
    try { await expect(pending).rejects.toMatchObject({ name: 'AbortError' }) }
    finally { clearTimeout(cancel) }
    file = await files.read('main.typ')
    await files.writeText('main.typ', '= Recovered', file.sha256)
    expect((await commands.query('document.validate')).valid).toBe(true)
    expect((await commands.query('workspace.info')).mainFile).toBe('main.typ')
  } finally { await commands.close(); await files.close(); await rm(root, { recursive: true, force: true }) }
}, 15_000)
