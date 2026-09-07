import { mkdtemp, mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { expect, test } from 'vitest'
import { openTylinaWorkspace } from '../../../../../integrations/npm-sdk/entries/local'

const smoke = process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1' ? test : test.skip
smoke('standalone SDK discovers, edits, validates, renders and exports a lazily read real Typst workspace', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-local-commands-')))
  const repository = resolve('../..')
  await mkdir(join(root, 'chapters'))
  await writeFile(join(root, 'main.typ'), '= Local Agent\n\n#include "chapters/body.typ"')
  await writeFile(join(root, 'chapters/body.typ'), 'Original body.')
  const unused = await open(join(root, 'unused.bin'), 'w'); await unused.truncate(256 * 1024 * 1024); await unused.close()
  const commands = await openTylinaWorkspace({ workspace: root, mainFile: 'main.typ',
    runtime: { sidecar: { command: join(repository, 'target/release/tylina-tinymist'), args: ['--serve'] },
      lsp: { command: join(repository, 'release/npm/native-darwin-arm64/runtime/tinymist'), args: ['lsp'] } },
    skillsRoot: join(repository, 'apps/desktop/resources/skills') })
  try {
    expect((await commands.describe()).tool.name).toBe('tylina')
    expect((await commands.describe()).instructions).toContain('standalone disk workspace')
    const help = await commands.query<{ commands: { command: string }[] }>('help')
    expect(help.commands.map(({ command }) => command)).toContain('document.export')
    expect(help.commands.map(({ command }) => command)).not.toContain('editor.state')
    expect((await commands.query('workspace.info')).mainFile).toBe('main.typ')
    expect((await commands.query('document.validate')).valid).toBe(true)
    const file = await commands.query<{ text: string; sha256: string }>('file.read', { file: 'chapters/body.typ' })
    const edit = await commands.query('file.edit', { file: 'chapters/body.typ', expectedSha256: file.sha256,
      edits: [{ start: 0, end: file.text.length, text: 'Written through the shared command protocol.' }] })
    expect(edit).toMatchObject({ applied: true, saved: true })
    await expect(commands.query('file.edit', { file: 'chapters/body.typ', expectedSha256: file.sha256,
      edits: [{ start: 0, end: 1, text: 'X' }] })).rejects.toThrow('latest')
    expect((await commands.query('document.validate')).valid).toBe(true)
    const page = await commands.execute('render.page', { page: 1, ppi: 72 })
    expect(page.content.some((content) => content.type === 'image' && content.mimeType === 'image/png')).toBe(true)
    for (const format of ['pdf', 'png', 'svg']) {
      const exported = await commands.query<{ paths: string[] }>('document.export', {
        format, destination: format === 'pdf' ? 'exports/document.pdf' : `exports/${format}`, ppi: 72
      })
      const bytes = await readFile(join(root, exported.paths[0]))
      if (format === 'pdf') expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
      else if (format === 'png') expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
      else expect(bytes.toString()).toContain('<svg')
    }
    await expect(commands.query('document.export', { format: 'pdf', destination: 'exports/document.pdf' })).rejects.toThrow('already exists')
    const skill = await commands.query('skill.read', { path: 'typst-authoring/SKILL.md' })
    expect(skill.available).toBe(true)
    await commands.query('file.write', { file: 'next.typ', contents: '= Another main', expectedSha256: null })
    await commands.query('document.setMain', { file: 'next.typ' })
    expect((await commands.query('workspace.info')).mainFile).toBe('next.typ')
    expect((await commands.query('document.outline')).headings).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Another main' })]))
    expect(await readFile(join(root, 'chapters/body.typ'), 'utf8')).toBe('Written through the shared command protocol.')
  } finally { await commands.close(); await rm(root, { recursive: true, force: true }) }
  await expect(commands.query('workspace.info')).rejects.toMatchObject({ name: 'AbortError' })
}, 30_000)

smoke('an empty standalone workspace can create a main and recover after an owned compilation is cancelled', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-local-empty-')))
  const repository = resolve('../..')
  const commands = await openTylinaWorkspace({ workspace: root, skillsRoot: null,
    runtime: { sidecar: { command: join(repository, 'target/release/tylina-tinymist'), args: ['--serve'] },
      lsp: { command: join(repository, 'release/npm/native-darwin-arm64/runtime/tinymist'), args: ['lsp'] } } })
  try {
    expect((await commands.query('workspace.info')).mainFile).toBeNull()
    expect((await commands.execute('document.validate')).structuredContent).toMatchObject({ valid: false, mainFile: null })
    await commands.query('file.write', { file: 'main.typ', contents: '= Initial', expectedSha256: null })
    await commands.query('document.setMain', { file: 'main.typ' })
    let file = await commands.query<{ sha256: string }>('file.read', { file: 'main.typ' })
    await commands.query('file.write', { file: 'main.typ', contents: '#lorem(500000)', expectedSha256: file.sha256 })
    const controller = new AbortController()
    const pending = commands.execute('render.page', { page: 1 }, { signal: controller.signal })
    const cancel = setTimeout(() => controller.abort(), 50)
    try { await expect(pending).rejects.toMatchObject({ name: 'AbortError' }) }
    finally { clearTimeout(cancel) }
    file = await commands.query<{ sha256: string }>('file.read', { file: 'main.typ' })
    await commands.query('file.write', { file: 'main.typ', contents: '= Recovered', expectedSha256: file.sha256 })
    expect((await commands.query('document.validate')).valid).toBe(true)
    expect((await commands.query('workspace.info')).mainFile).toBe('main.typ')
  } finally { await commands.close(); await rm(root, { recursive: true, force: true }) }
}, 15_000)
