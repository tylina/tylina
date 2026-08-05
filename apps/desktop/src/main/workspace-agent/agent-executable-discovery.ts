import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

type ListDirectories = (path: string) => Promise<string[]>

export async function resolveAgentExecutableSearchDirectories({
  env = process.env,
  platform = process.platform,
  homePath = homedir(),
  listDirectories = listChildDirectories
}: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  homePath?: string
  listDirectories?: ListDirectories
} = {}): Promise<string[]> {
  const path = platform === 'win32' ? win32 : posix
  const directories: string[] = []
  const append = (candidate: string | undefined): void => {
    const normalized = candidate?.trim()
    if (!normalized) return
    directories.push(unwrapQuotedPath(normalized))
  }

  const inheritedPath = readEnvironmentValue(env, 'PATH')
  if (inheritedPath) {
    for (const directory of inheritedPath.split(path.delimiter)) {
      append(directory)
    }
  }

  if (platform === 'win32') {
    append(readEnvironmentValue(env, 'PNPM_HOME'))
    append(readEnvironmentValue(env, 'NVM_SYMLINK'))
    append(readEnvironmentValue(env, 'NVM_HOME'))
    const appData = readEnvironmentValue(env, 'APPDATA')
    const localAppData = readEnvironmentValue(env, 'LOCALAPPDATA')
    const chocolatey = readEnvironmentValue(env, 'ChocolateyInstall')
    append(appData ? path.join(appData, 'npm') : undefined)
    append(localAppData
      ? path.join(localAppData, 'Microsoft', 'WinGet', 'Links')
      : undefined)
    append(path.join(homePath, 'scoop', 'shims'))
    append(chocolatey ? path.join(chocolatey, 'bin') : undefined)
    append(path.join(homePath, '.local', 'bin'))
    append(path.join(homePath, '.bun', 'bin'))
    append(path.join(homePath, '.cargo', 'bin'))
    append(path.join(homePath, '.volta', 'bin'))
    append(path.join(homePath, 'AppData', 'Local', 'pnpm'))
    return deduplicateDirectories(directories, platform)
  }

  append(readEnvironmentValue(env, 'PNPM_HOME'))
  append(readEnvironmentValue(env, 'NVM_BIN'))
  const bunInstall = readEnvironmentValue(env, 'BUN_INSTALL')
  const voltaHome = readEnvironmentValue(env, 'VOLTA_HOME')
  append(bunInstall ? path.join(bunInstall, 'bin') : undefined)
  append(voltaHome ? path.join(voltaHome, 'bin') : undefined)
  append(path.join(homePath, '.local', 'bin'))
  append(path.join(homePath, '.opencode', 'bin'))
  append(path.join(homePath, '.bun', 'bin'))
  append(path.join(homePath, '.cargo', 'bin'))
  append(path.join(homePath, '.volta', 'bin'))
  append(path.join(homePath, '.asdf', 'shims'))
  append(path.join(homePath, '.local', 'share', 'mise', 'shims'))
  append(path.join(homePath, '.local', 'share', 'pnpm'))
  if (platform === 'darwin') append(path.join(homePath, 'Library', 'pnpm'))
  if (platform === 'darwin') append('/opt/homebrew/bin')
  append('/usr/local/bin')
  append('/usr/bin')
  append('/bin')

  const nvmVersionsPath = path.join(homePath, '.nvm', 'versions', 'node')
  const nvmVersions = await listDirectories(nvmVersionsPath).catch(() => [])
  nvmVersions.sort((left, right) => right.localeCompare(
    left,
    'en',
    { numeric: true }
  ))
  for (const version of nvmVersions) {
    append(path.join(nvmVersionsPath, version, 'bin'))
  }

  return deduplicateDirectories(directories, platform)
}

export function createAgentExecutableEnvironment({
  env,
  platform,
  directories
}: {
  env: NodeJS.ProcessEnv
  platform: NodeJS.Platform
  directories: string[]
}): NodeJS.ProcessEnv {
  const next = { ...env }
  const pathKey = Object.keys(next).find(
    (key) => key.toLocaleLowerCase() === 'path'
  ) ?? (platform === 'win32' ? 'Path' : 'PATH')
  next[pathKey] = directories.join(
    platform === 'win32' ? win32.delimiter : posix.delimiter
  )
  return next
}

async function listChildDirectories(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
}

function deduplicateDirectories(
  directories: string[],
  platform: NodeJS.Platform
): string[] {
  const seen = new Set<string>()
  return directories.filter((directory) => {
    const key = platform === 'win32'
      ? directory.toLocaleLowerCase()
      : directory
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function readEnvironmentValue(
  env: NodeJS.ProcessEnv,
  name: string
): string | undefined {
  const exact = env[name]
  if (exact !== undefined) return exact
  const lowerName = name.toLocaleLowerCase()
  return Object.entries(env).find(
    ([key]) => key.toLocaleLowerCase() === lowerName
  )?.[1]
}

function unwrapQuotedPath(path: string): string {
  return path.startsWith('"') && path.endsWith('"') && path.length >= 2
    ? path.slice(1, -1)
    : path
}
