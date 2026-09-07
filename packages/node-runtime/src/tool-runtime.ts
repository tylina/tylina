import { posix, win32 } from 'node:path'

export type TylinaToolRuntimeStatus =
  | {
      status: 'ready'
      uvExecutable: string
      uvSource: 'system' | 'managed'
      environment: Record<string, string>
    }
  | {
      status: 'installing'
      environment: Record<string, string>
      message: string
    }
  | {
      status: 'failed'
      environment: Record<string, string>
      message: string
      retryable: true
    }
  | {
      status: 'unavailable'
      environment: Record<string, string>
      message: string
      retryable: false
    }

export interface TylinaToolRuntime {
  request(options?: { retry?: boolean }): Promise<TylinaToolRuntimeStatus>
  dispose(): void | Promise<void>
}

export type InstallManagedUv = (request: {
  destinationDirectory: string
  signal: AbortSignal
}) => Promise<string>

export async function resolveInstalledUv({
  platform,
  env,
  homeDirectory,
  resolveOnPath,
  canExecute
}: {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  homeDirectory: string
  resolveOnPath: () => Promise<string | null>
  canExecute: (path: string) => Promise<boolean>
}): Promise<string | null> {
  const onPath = await resolveOnPath()
  if (onPath) return onPath

  const path = platform === 'win32' ? win32 : posix
  const executableName = platform === 'win32' ? 'uv.exe' : 'uv'
  const candidates = new Set<string>()
  const addDirectory = (directory: string | undefined): void => {
    if (directory && path.isAbsolute(directory)) {
      candidates.add(path.join(directory, executableName))
    }
  }

  addDirectory(env.XDG_BIN_HOME)
  if (env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME)) {
    addDirectory(path.join(path.dirname(env.XDG_DATA_HOME), 'bin'))
  }
  addDirectory(path.join(homeDirectory, '.local', 'bin'))
  addDirectory(path.join(homeDirectory, '.cargo', 'bin'))
  if (platform === 'darwin') {
    addDirectory('/opt/homebrew/bin')
    addDirectory('/usr/local/bin')
    addDirectory('/opt/local/bin')
  } else if (platform === 'linux') {
    addDirectory('/usr/local/bin')
    addDirectory('/usr/bin')
    addDirectory('/snap/bin')
  }

  for (const candidate of candidates) {
    if (await canExecute(candidate)) return candidate
  }
  return null
}

export function createManagedToolRuntime({
  runtimeRootPath,
  platform,
  resolveSystemUv,
  canExecute,
  installManagedUv,
  background = true
}: {
  runtimeRootPath: string
  platform: NodeJS.Platform
  resolveSystemUv: () => Promise<string | null>
  canExecute: (path: string) => Promise<boolean>
  installManagedUv: InstallManagedUv
  /** One-shot owners wait for installation rather than returning an orphaned background task. */
  background?: boolean
}): TylinaToolRuntime {
  const path = platform === 'win32' ? win32 : posix
  const environment = createManagedUvEnvironment(runtimeRootPath, path)
  const managedUvDirectory = path.join(runtimeRootPath, 'uv')
  const managedUvPath = path.join(
    managedUvDirectory,
    platform === 'win32' ? 'uv.exe' : 'uv'
  )
  let discovered: TylinaToolRuntimeStatus | null = null
  let discovery: Promise<TylinaToolRuntimeStatus> | null = null
  let installation: Promise<void> | null = null
  let installationController: AbortController | null = null
  let installAttempted = false
  let disposed = false

  return {
    async request({ retry = false } = {}) {
      if (disposed) throw new Error('Tool runtime is disposed')
      if (retry && discovered?.status === 'failed' && !installation) {
        discovered = null
        discovery = null
      }
      const current = await discoverRuntime()
      if (disposed) throw new Error('Tool runtime is disposed')
      if (current.status === 'ready' || current.status === 'unavailable') {
        return current
      }
      if (current.status === 'installing') return background ? current : finishInstallation()
      if (current.status === 'failed' && installAttempted && !retry) return current
      startInstallation()
      if (!background) return finishInstallation()
      return {
        status: 'installing',
        environment,
        message: 'Tylina is preparing uv in the background. Continue other work and retry later.'
      }
    },

    dispose() {
      disposed = true
      installationController?.abort()
      return installation ?? Promise.resolve()
    }
  }

  async function finishInstallation(): Promise<TylinaToolRuntimeStatus> {
    await installation
    if (disposed) throw new Error('Tool runtime is disposed')
    if (!discovered || discovered.status === 'installing') throw new Error('Tool runtime preparation did not finish')
    return discovered
  }

  async function discoverRuntime(): Promise<TylinaToolRuntimeStatus> {
    if (discovered) return discovered
    discovery ??= performDiscovery()
    return discovery
  }

  async function performDiscovery(): Promise<TylinaToolRuntimeStatus> {
    if (!isSupportedPlatform(platform)) {
      return save({
        status: 'unavailable',
        environment,
        message: `Tylina cannot prepare uv on ${platform}.`,
        retryable: false
      })
    }
    const systemUv = await resolveSystemUv()
    if (systemUv && await canExecute(systemUv)) {
      return save({
        status: 'ready',
        uvExecutable: systemUv,
        uvSource: 'system',
        environment
      })
    }
    if (await canExecute(managedUvPath)) {
      return save({
        status: 'ready',
        uvExecutable: managedUvPath,
        uvSource: 'managed',
        environment
      })
    }
    return save({
      status: 'failed',
      environment,
      message: 'uv is not available yet.',
      retryable: true
    })
  }

  function startInstallation(): void {
    if (installation || disposed) return
    installAttempted = true
    const controller = new AbortController()
    installationController = controller
    discovered = {
      status: 'installing',
      environment,
      message: 'Tylina is preparing uv in the background. Continue other work and retry later.'
    }
    installation = installManagedUv({
      destinationDirectory: managedUvDirectory,
      signal: controller.signal
    }).then(async (installedPath) => {
      if (disposed) return
      if (!await canExecute(installedPath)) {
        throw new Error('The installed uv executable is unavailable')
      }
      discovered = {
        status: 'ready',
        uvExecutable: installedPath,
        uvSource: 'managed',
        environment
      }
    }).catch((error) => {
      if (disposed) return
      discovered = {
        status: 'failed',
        environment,
        message: boundedError(error),
        retryable: true
      }
    }).finally(() => {
      installation = null
      installationController = null
    })
  }

  function save(status: TylinaToolRuntimeStatus): TylinaToolRuntimeStatus {
    discovered = status
    return status
  }
}

function createManagedUvEnvironment(
  runtimeRootPath: string,
  path: Pick<typeof posix, 'join'>
): Record<string, string> {
  return {
    UV_CACHE_DIR: path.join(runtimeRootPath, 'cache'),
    UV_PYTHON_INSTALL_DIR: path.join(runtimeRootPath, 'python'),
    UV_TOOL_DIR: path.join(runtimeRootPath, 'tools'),
    PYTHONDONTWRITEBYTECODE: '1'
  }
}

function isSupportedPlatform(platform: NodeJS.Platform): boolean {
  return platform === 'darwin' || platform === 'linux' || platform === 'win32'
}

function boundedError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.trim().slice(0, 2_048) || 'Tylina could not prepare uv.'
}
