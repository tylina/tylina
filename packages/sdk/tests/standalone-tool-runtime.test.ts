import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createManagedToolRuntime } from '@tylina/node-runtime/tool-runtime'
import { openTylinaWorkspace } from '@tylina/sdk/local'

test('one-shot runtime waits for installation and refuses work after disposal', async () => {
  let installed = false, finish!: (path: string) => void
  const runtime = createManagedToolRuntime({ runtimeRootPath: '/runtime', platform: 'linux', background: false,
    resolveSystemUv: async () => null, canExecute: async () => installed,
    installManagedUv: () => new Promise((resolve) => { finish = resolve }) })
  let returned = false
  const pending = runtime.request().then((value) => { returned = true; return value })
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(returned).toBe(false)
  installed = true; finish('/runtime/uv/uv')
  expect(await pending).toMatchObject({ status: 'ready', uvSource: 'managed' })
  await runtime.dispose()
  await expect(runtime.request()).rejects.toThrow('disposed')
})

test('disposing during discovery cannot start a late installer', async () => {
  let discover!: (path: string | null) => void
  const installManagedUv = vi.fn()
  const runtime = createManagedToolRuntime({ runtimeRootPath: '/runtime', platform: 'linux', background: false,
    resolveSystemUv: () => new Promise((resolve) => { discover = resolve }), canExecute: async () => false, installManagedUv })
  const pending = runtime.request()
  await runtime.dispose(); discover(null)
  await expect(pending).rejects.toThrow('disposed')
  expect(installManagedUv).not.toHaveBeenCalled()
})

test.runIf(process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1')('ordinary host execution runs a shipped Skill script in the existing workspace without adopting its Python project', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-real-skill-runtime-'))), repository = resolve('../..')
  await writeFile(join(root, 'main.typ'), '= Existing document')
  await writeFile(join(root, 'pyproject.toml'), 'This unrelated project must not be parsed')
  const commands = await openTylinaWorkspace({ workspace: root, mainFile: 'main.typ',
    skillsRoot: join(repository, 'release/npm/web-assets/skills'),
    runtime: { sidecar: { command: join(repository, `artifacts/native/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['--serve'] },
      lsp: { command: join(repository, `artifacts/native/tinymist${process.platform === 'win32' ? '.exe' : ''}`), args: ['lsp'] } } })
  try {
    const workspace = await commands.query<{ skillsRoot: string }>('workspace.info')
    const { stdout } = await promisify(execFile)('uv', ['run', '--no-project',
      join(workspace.skillsRoot, 'typst-slides/scripts/project_manager.py'), 'workspace', root, '--entry', 'main.typ', '--json'],
    { cwd: root, env: process.env, timeout: 30_000 })
    expect(JSON.parse(stdout)).toMatchObject({ workspace: root, entry: 'main.typ', prepared: false })
    expect((await commands.query('document.validate')).valid).toBe(true)
  } finally { await commands.close(); await rm(root, { recursive: true, force: true }) }
}, 45_000)
