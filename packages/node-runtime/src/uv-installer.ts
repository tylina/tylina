import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
    await mkdir(destinationDirectory, { recursive: true })
    const temporaryDirectory = await mkdtemp(join(destinationDirectory, '.install-'))
    const plan = createUvInstallerPlan({
      platform,
      destinationDirectory,
      temporaryDirectory,
      env
    })
    try {
      const installer = await downloadInstaller(plan.url, signal, fetchInstaller)
      await writeFile(plan.scriptPath, installer, { mode: 0o700 })
      if (platform !== 'win32') await chmod(plan.scriptPath, 0o700)
      await executeInstaller({ ...plan, signal })
      return plan.executablePath
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true })
    }
  }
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
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), INSTALLER_DOWNLOAD_TIMEOUT_MS)
  const abort = (): void => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetchInstaller(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'follow',
      signal: controller.signal
    })
    if (!response.ok) {
      throw new Error(`uv installer returned HTTP ${response.status}`)
    }
    const declaredLength = Number(response.headers.get('content-length') ?? 0)
    if (Number.isFinite(declaredLength) && declaredLength > MAX_INSTALLER_BYTES) {
      throw new Error('uv installer is unexpectedly large')
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_INSTALLER_BYTES) {
      throw new Error('uv installer download is invalid')
    }
    return bytes
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}

async function executeInstaller({
  command,
  args,
  env,
  signal
}: {
  command: string
  args: string[]
  env: NodeJS.ProcessEnv
  signal: AbortSignal
}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile(command, args, {
      env,
      signal,
      timeout: INSTALLER_PROCESS_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    }, (error, _stdout, stderr) => {
      if (!error) {
        resolve()
        return
      }
      const detail = stderr.trim().slice(0, 1_024)
      reject(new Error(detail || error.message || 'uv installer failed'))
    })
  })
}
