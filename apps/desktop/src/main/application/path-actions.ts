import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const runFile = promisify(execFile)

const FINDER_INFORMATION_SCRIPT = `
on run argv
  set targetPath to item 1 of argv
  tell application "Finder"
    activate
    open information window of (POSIX file targetPath as alias)
  end tell
end run
`

const WINDOWS_PROPERTIES_SCRIPT =
  'param([string]$path) Start-Process -LiteralPath $path -Verb Properties'

export function createHostPathActions({
  platform,
  revealPath,
  openPath,
  run = runHostCommand
}: {
  platform: NodeJS.Platform
  revealPath: (path: string) => void | Promise<void>
  openPath: (path: string) => void | Promise<void>
  run?: (command: string, args: string[]) => Promise<void>
}): {
  showPathInfo(path: string): Promise<void>
  openPath(path: string): Promise<void>
} {
  return {
    async showPathInfo(path) {
      try {
        if (platform === 'darwin') {
          await run('osascript', ['-e', FINDER_INFORMATION_SCRIPT, path])
          return
        }
        if (platform === 'win32') {
          await run('powershell.exe', [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            WINDOWS_PROPERTIES_SCRIPT,
            path
          ])
          return
        }
      } catch {
        // Falling back to reveal keeps file inspection available when an OS declines the command.
      }
      await revealPath(path)
    },
    async openPath(path) {
      await openPath(path)
    }
  }
}

async function runHostCommand(command: string, args: string[]): Promise<void> {
  await runFile(command, args)
}
