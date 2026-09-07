import { executeInstaller } from './installer-process'
import { access, chmod, link, lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, posix, win32 } from 'node:path'

import type { InstallManagedUv } from './tool-runtime'

type InstallerFetch = (url: string, request: RequestInit) => Promise<Response>

const UV_VERSION = '0.12.1'
const INSTALLER_DOWNLOAD_TIMEOUT_MS = 20_000
const INSTALLER_PROCESS_TIMEOUT_MS = 90_000
const MAX_INSTALLER_BYTES = 1024 * 1024

export function createStandaloneUvInstaller({
  platform,
  env = process.env,
  fetchInstaller = globalThis.fetch
}: {
  platform: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  fetchInstaller?: InstallerFetch
}): InstallManagedUv {
  return async ({ destinationDirectory, signal }) => {
    signal.throwIfAborted()
    await mkdir(destinationDirectory, { recursive: true })
    const temporaryDirectory = await mkdtemp(join(destinationDirectory, '.install-'))
    const plan = createUvInstallerPlan({
      platform,
      destinationDirectory: join(temporaryDirectory, 'payload'),
      temporaryDirectory,
      env
    })
    try {
      const installer = await downloadInstaller(plan.url, signal, fetchInstaller)
      signal.throwIfAborted()
      await writeFile(plan.scriptPath, installer, { mode: 0o700, signal })
      if (platform !== 'win32') await chmod(plan.scriptPath, 0o700)
      await executeInstaller({ ...plan, signal, timeoutMs: INSTALLER_PROCESS_TIMEOUT_MS })
      signal.throwIfAborted()
      const executablePath = join(destinationDirectory, platform === 'win32' ? 'uv.exe' : 'uv')
      await requireExecutable(plan.executablePath, platform)
      // A hard link publishes the complete inode without overwriting another installer's result.
      try { await link(plan.executablePath, executablePath) }
      catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error
        await requireExecutable(executablePath, platform)
      }
      return executablePath
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true })
    }
  }
}

async function requireExecutable(path: string, platform: NodeJS.Platform): Promise<void> {
  const info = await lstat(path)
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('The managed uv executable is not a regular file')
  await access(path, platform === 'win32' ? constants.F_OK : constants.X_OK)
}

export function createUvInstallerPlan({
  platform,
  destinationDirectory,
  temporaryDirectory,
  env
}: {
  platform: NodeJS.Platform
  destinationDirectory: string
  temporaryDirectory: string
  env: NodeJS.ProcessEnv
}): {
  url: string
  command: string
  args: string[]
  scriptPath: string
  executablePath: string
  env: NodeJS.ProcessEnv
} {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const scriptName = windows ? 'install.ps1' : 'install.sh'
  const scriptPath = path.join(temporaryDirectory, scriptName)
  return {
    url: `https://astral.sh/uv/${UV_VERSION}/${scriptName}`,
    command: windows ? 'powershell.exe' : '/bin/sh',
    args: windows
      ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
      : [scriptPath],
    scriptPath,
    executablePath: path.join(destinationDirectory, windows ? 'uv.exe' : 'uv'),
    env: {
      ...env,
      UV_UNMANAGED_INSTALL: destinationDirectory,
      UV_NO_MODIFY_PATH: '1'
    }
  }
}

async function downloadInstaller(url: string, signal: AbortSignal, fetchInstaller: InstallerFetch): Promise<Buffer> {
  signal.throwIfAborted()
  const current = AbortSignal.any([signal, AbortSignal.timeout(INSTALLER_DOWNLOAD_TIMEOUT_MS)])
  const response = await fetchInstaller(url, {
    method: 'GET', credentials: 'omit', redirect: 'follow', signal: current
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`uv installer returned HTTP ${response.status}`)
  }
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (!response.body || (Number.isFinite(declaredLength) && declaredLength > MAX_INSTALLER_BYTES)) {
    await response.body?.cancel()
    throw new Error('uv installer is unexpectedly large or empty')
  }
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    current.throwIfAborted()
    length += chunk.byteLength
    if (length > MAX_INSTALLER_BYTES) throw new Error('uv installer is unexpectedly large')
    chunks.push(Buffer.from(chunk))
  }
  current.throwIfAborted()
  if (!length) throw new Error('uv installer download is empty')
  return Buffer.concat(chunks)
}
