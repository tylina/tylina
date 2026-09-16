import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { expect, test } from 'vitest'

import { openTylinaWorkspace } from '@tylina/sdk/local'

const smoke = process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1' ? test : test.skip

smoke('standalone SDK inspects one live exact package through Tinymist', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-local-package-'))
  const repository = resolve('../..')
  await writeFile(join(root, 'main.typ'), '= Package inspection')
  const commands = await openTylinaWorkspace({
    workspace: root,
    mainFile: 'main.typ',
    skillsRoot: null,
    templates: false,
    runtime: {
      sidecar: {
        command: join(repository, 'artifacts/native/tylina-tinymist'),
        args: ['--serve']
      },
      lsp: {
        command: join(repository, 'artifacts/native/tinymist'),
        args: ['lsp']
      }
    }
  })

  try {
    const list = await commands.query<{
      available: boolean
      packages: Array<{ name: string; spec: string; entrypoint: string }>
    }>('package.list', { query: 'cetz', limit: 5 })
    expect(list.available).toBe(true)
    const selected = list.packages.find(({ name }) => name === 'cetz')
    expect(selected).toBeDefined()
    const result = await commands.query<{
      available: boolean
      package: { spec: string }
      manifest: { path: string }
      entrypoint: { path: string }
      files: { paths: string[] }
      source: { path: string }
    }>('package.inspect', {
      spec: selected!.spec,
      include: ['manifest', 'entrypoint', 'files', 'source'],
      path: selected!.entrypoint
    })
    expect(result).toMatchObject({
      available: true,
      package: { spec: selected!.spec },
      manifest: { path: 'typst.toml' },
      entrypoint: { path: selected!.entrypoint },
      source: { path: selected!.entrypoint }
    })
    expect(result.files.paths).toContain('typst.toml')
    expect(result.files.paths).toContain(selected!.entrypoint)
  } finally {
    await commands.close()
    await rm(root, { recursive: true, force: true })
  }
}, 120_000)
