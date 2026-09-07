import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createStandaloneUvInstaller } from '@tylina/node-runtime/uv-installer'

test('pre-cancelled installation never fetches or executes an installer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-uv-pre-cancel-'))
  const fetchInstaller = vi.fn().mockResolvedValue(new Response('exit 0'))
  try {
    const install = createStandaloneUvInstaller({ platform: process.platform, fetchInstaller })
    await expect(install({ destinationDirectory: root, signal: AbortSignal.abort() })).rejects.toBeDefined()
    expect(fetchInstaller).not.toHaveBeenCalled()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.runIf(process.platform !== 'win32')('cancelling an installer stops its shell and downloader child before settling', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-uv-process-'))
  const install = createStandaloneUvInstaller({ platform: process.platform,
    env: { ...process.env, TYLINA_TEST_PID_PATH: join(root, 'child.pid') },
    fetchInstaller: async () => new Response('mkdir -p "$UV_UNMANAGED_INSTALL"\nprintf partial > "$UV_UNMANAGED_INSTALL/uv"\nsleep 30 &\nprintf "%s" "$!" > "$TYLINA_TEST_PID_PATH"\nwait\n') })
  const controller = new AbortController()
  const pending = install({ destinationDirectory: root, signal: controller.signal })
  let childPid: number | undefined
  try {
    await vi.waitFor(async () => { childPid = Number(await readFile(join(root, 'child.pid'), 'utf8')); expect(childPid).toBeGreaterThan(0) })
    controller.abort()
    await expect(pending).rejects.toBeDefined()
    await vi.waitFor(() => expect(() => process.kill(childPid!, 0)).toThrow(), { timeout: 1000 })
    await expect(readFile(join(root, 'uv'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    controller.abort()
    if (childPid) { try { process.kill(childPid, 'SIGKILL') } catch {} }
    await pending.catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
}, 5000)

test.runIf(process.env.TYLINA_LOCAL_COMMAND_SMOKE === '1')('the pinned official installer produces an executable in an isolated managed directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-real-uv-install-'))
  try {
    const executable = await createStandaloneUvInstaller({ platform: process.platform })({
      destinationDirectory: root, signal: AbortSignal.timeout(110_000)
    })
    const { stdout } = await promisify(execFile)(executable, ['--version'], { timeout: 5000 })
    expect(stdout).toContain('uv 0.12.1')
  } finally { await rm(root, { recursive: true, force: true }) }
}, 120_000)

test.runIf(process.platform !== 'win32')('concurrent installers publish one complete executable and remove their staging directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-uv-publication-'))
  const script = `mkdir -p "$UV_UNMANAGED_INSTALL"
cat > "$UV_UNMANAGED_INSTALL/uv" <<'UV'
#!/bin/sh
printf ready
UV
chmod +x "$UV_UNMANAGED_INSTALL/uv"
`
  const install = createStandaloneUvInstaller({ platform: process.platform, fetchInstaller: async () => new Response(script) })
  try {
    const paths = await Promise.all([install({ destinationDirectory: root, signal: new AbortController().signal }),
      install({ destinationDirectory: root, signal: new AbortController().signal })])
    expect(paths).toEqual([join(root, 'uv'), join(root, 'uv')])
    expect((await promisify(execFile)(paths[0], [])).stdout).toBe('ready')
    expect(await readdir(root)).toEqual(['uv'])
  } finally { await rm(root, { recursive: true, force: true }) }
})
