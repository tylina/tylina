import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

export interface ResolvedTerminalShell {
  file: string
  args: string[]
}

type ExecutableExists = (candidate: string) => boolean

export function resolveTerminalShell(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  executableExists: ExecutableExists = existsSync
): ResolvedTerminalShell {
  if (platform === 'win32') {
    return resolveWindowsTerminalShell(env, executableExists)
  }

  const configuredShell = env.SHELL
  const file = configuredShell && executableExists(configuredShell)
    ? configuredShell
    : platform === 'darwin'
      ? '/bin/zsh'
      : '/bin/sh'
  return { file, args: ['-l'] }
}

function resolveWindowsTerminalShell(
  env: NodeJS.ProcessEnv,
  executableExists: ExecutableExists
): ResolvedTerminalShell {
  const programFiles = getEnvironmentValue(env, 'ProgramFiles')
  const pwsh = findWindowsExecutable('pwsh.exe', env, executableExists) ??
    findFirstExisting([
      programFiles ? win32.join(programFiles, 'PowerShell', '7', 'pwsh.exe') : undefined
    ], executableExists)
  if (pwsh) return { file: pwsh, args: ['-NoLogo'] }

  const systemRoot = getEnvironmentValue(env, 'SystemRoot')
  const windowsPowerShell = findFirstExisting([
    systemRoot
      ? win32.join(
          systemRoot,
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe'
        )
      : undefined
  ], executableExists) ?? findWindowsExecutable('powershell.exe', env, executableExists)
  if (windowsPowerShell) return { file: windowsPowerShell, args: ['-NoLogo'] }

  return {
    file: getEnvironmentValue(env, 'ComSpec') || 'cmd.exe',
    args: []
  }
}

function findWindowsExecutable(
  name: string,
  env: NodeJS.ProcessEnv,
  executableExists: ExecutableExists
): string | undefined {
  const path = getEnvironmentValue(env, 'Path')
  if (!path) return undefined

  for (const entry of path.split(win32.delimiter)) {
    const directory = unquote(entry.trim())
    if (!directory) continue
    const candidate = win32.join(directory, name)
    if (executableExists(candidate)) return candidate
  }
  return undefined
}

function findFirstExisting(
  candidates: Array<string | undefined>,
  executableExists: ExecutableExists
): string | undefined {
  return candidates.find((candidate): candidate is string => {
    return typeof candidate === 'string' && executableExists(candidate)
  })
}

function getEnvironmentValue(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const normalizedKey = key.toUpperCase()
  for (const [candidate, value] of Object.entries(env)) {
    if (candidate.toUpperCase() === normalizedKey && typeof value === 'string') {
      return value
    }
  }
  return undefined
}

function unquote(value: string): string {
  return value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value
}
