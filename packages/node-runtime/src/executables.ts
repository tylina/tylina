import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { posix, win32 } from 'node:path'

export async function resolveConfiguredExecutable(
  command: string,
  {
    env,
    platform,
    canExecute,
    directories
  }: {
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    canExecute: (path: string) => Promise<boolean>
    directories?: string[]
  }
): Promise<string | null> {
  const pathImplementation = platform === 'win32' ? win32 : posix
  if (pathImplementation.isAbsolute(command)) {
    return await canExecute(command) ? command : null
  }
  if (pathImplementation.basename(command) !== command) return null
  return resolveExecutableOnPath(command, {
    env,
    platform,
    canExecute,
    directories
  })
}


export async function resolveExecutableOnPath(
  command: string,
  {
    env,
    platform,
    canExecute,
    directories
  }: {
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    canExecute: (path: string) => Promise<boolean>
    directories?: string[]
  }
): Promise<string | null> {
  const pathImplementation = platform === 'win32' ? win32 : posix
  if (!command || pathImplementation.basename(command) !== command) return null
  const pathValue = readEnvironmentValue(env, 'PATH')
  const searchDirectories = directories ?? (
    pathValue ? pathValue.split(pathImplementation.delimiter) : []
  )
  const extensions = platform === 'win32'
    ? createWindowsExecutableExtensions(command, env)
    : ['']
  for (const rawDirectory of searchDirectories) {
    const directory = unwrapQuotedPath(rawDirectory)
    if (!directory) continue
    for (const extension of extensions) {
      const candidate = pathImplementation.join(directory, `${command}${extension}`)
      if (await canExecute(candidate)) return candidate
    }
  }
  return null
}


export function createExecutableInspector(
  platform: NodeJS.Platform
): (path: string) => Promise<boolean> {
  return async (path) => {
    try {
      const info = await stat(path)
      if (!info.isFile()) return false
      await access(path, platform === 'win32' ? constants.F_OK : constants.X_OK)
      return true
    } catch {
      return false
    }
  }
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

function createWindowsExecutableExtensions(
  command: string,
  env: NodeJS.ProcessEnv
): string[] {
  if (win32.extname(command)) return ['']
  const pathExt = readEnvironmentValue(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD'
  return pathExt
    .split(win32.delimiter)
    .map((extension) => extension.trim())
    .filter(Boolean)
}

function unwrapQuotedPath(path: string): string {
  const trimmed = path.trim()
  return trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
    ? trimmed.slice(1, -1)
    : trimmed
}
