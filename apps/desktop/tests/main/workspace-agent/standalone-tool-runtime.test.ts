import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createManagedToolRuntime } from '@tylina/node-runtime/tool-runtime'
import { createLocalToolRuntime } from '../../../../../integrations/npm-sdk/local-tool-runtime'
import { openTylinaWorkspace } from '../../../../../integrations/npm-sdk/entries/local'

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

test('independent workspaces serialize preparation; queued cancellation is immediate and does not stop the active owner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-runtime-queue-'))
  let finish!: () => void, attempts = 0
  const ready = { status: 'ready' as const, uvSource: 'system' as const, uvExecutable: '/uv', environment: {} }
  const first = createLocalToolRuntime(root, () => ({
    async request() { attempts++; await new Promise<void>((resolve) => { finish = resolve }); return ready }, dispose() {}
  }))
  const second = createLocalToolRuntime(root, () => ({ async request() { attempts++; return ready }, dispose() {} }))
  try {
    const pending = first.request()
    await vi.waitFor(() => expect(attempts).toBe(1))
    const controller = new AbortController()
    const queued = second.request({}, controller.signal)
    await new Promise((resolve) => setTimeout(resolve, 20)); controller.abort()
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' })
    expect(attempts).toBe(1)
    finish(); await pending
    expect(await second.request()).toEqual(ready)
    expect(attempts).toBe(2)
  } finally { await first.dispose(); await second.dispose(); await rm(root, { recursive: true, force: true }) }
})

test('active cancellation waits for cleanup and permits a fresh runtime on the next request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-runtime-cancel-'))
  let finish!: () => void, started = false, cleanup = false, owners = 0
  const runtime = createLocalToolRuntime(root, () => ++owners > 1 ? {
    async request() { return { status: 'ready', uvSource: 'system', uvExecutable: '/uv', environment: {} } }, dispose() {}
  } : ({
    request: async () => { started = true; await new Promise<void>((resolve) => { finish = resolve });
      return { status: 'ready', uvSource: 'system', uvExecutable: '/uv', environment: {} } },
    async dispose() { await new Promise((resolve) => setTimeout(resolve, 10)); cleanup = true; finish() }
  }))
  try {
    const controller = new AbortController()
    const pending = runtime.request({}, controller.signal)
    await vi.waitFor(() => expect(started).toBe(true)); controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(cleanup).toBe(true)
    expect(await runtime.request()).toMatchObject({ status: 'ready' })
    expect(owners).toBe(2)
  } finally { await runtime.dispose(); await rm(root, { recursive: true, force: true }) }
})

test.runIf(process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1')('runtime.prepare runs a shipped Skill script in the existing workspace without adopting its Python project', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-real-skill-runtime-'))), repository = resolve('../..')
  await writeFile(join(root, 'main.typ'), '= Existing document')
  await writeFile(join(root, 'pyproject.toml'), 'This unrelated project must not be parsed')
  const commands = await openTylinaWorkspace({ workspace: root, mainFile: 'main.typ',
    skillsRoot: join(repository, 'release/npm/web-assets/skills'), scriptRuntime: { cacheDirectory: join(root, 'runtime-cache') },
    runtime: { sidecar: { command: join(repository, 'target/release/tylina-tinymist'), args: ['--serve'] },
      lsp: { command: join(repository, 'release/npm/native-darwin-arm64/runtime/tinymist'), args: ['lsp'] } } })
  try {
    const runtime = await commands.query<{ status: string; uvExecutable: string; environment: Record<string, string>; skillsRoot: string }>('runtime.prepare')
    expect(runtime.status).toBe('ready')
    const { stdout } = await promisify(execFile)(runtime.uvExecutable, ['run', '--no-project',
      join(runtime.skillsRoot, 'typst-slides/scripts/project_manager.py'), 'workspace', root, '--entry', 'main.typ', '--json'],
    { cwd: root, env: { ...process.env, ...runtime.environment }, timeout: 30_000 })
    expect(JSON.parse(stdout)).toMatchObject({ workspace: root, entry: 'main.typ', prepared: false })
    expect((await commands.query('document.validate')).valid).toBe(true)
  } finally { await commands.close(); await rm(root, { recursive: true, force: true }) }
}, 45_000)
