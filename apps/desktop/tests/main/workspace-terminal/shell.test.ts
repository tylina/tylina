import { describe, expect, test } from 'vitest'

import { resolveTerminalShell } from '../../../src/main/workspace-terminal/shell'

describe('workspace terminal shell resolution', () => {
  test('prefers PowerShell 7 over ComSpec on Windows', () => {
    const pwsh = String.raw`C:\Tools\PowerShell\pwsh.exe`
    const shell = resolveTerminalShell('win32', {
      Path: String.raw`C:\Tools\PowerShell;C:\Windows\System32`,
      ComSpec: String.raw`C:\Windows\System32\cmd.exe`
    }, (candidate) => candidate === pwsh)

    expect(shell).toEqual({ file: pwsh, args: ['-NoLogo'] })
  })

  test('uses the system Windows PowerShell before ComSpec', () => {
    const powershell = String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`
    const shell = resolveTerminalShell('win32', {
      SystemRoot: String.raw`C:\Windows`,
      ComSpec: String.raw`C:\Windows\System32\cmd.exe`
    }, (candidate) => candidate === powershell)

    expect(shell).toEqual({ file: powershell, args: ['-NoLogo'] })
  })

  test('falls back to ComSpec when PowerShell is unavailable', () => {
    const cmd = String.raw`C:\Windows\System32\cmd.exe`
    const shell = resolveTerminalShell('win32', { ComSpec: cmd }, () => false)

    expect(shell).toEqual({ file: cmd, args: [] })
  })

  test('keeps the configured Unix login shell', () => {
    const shell = resolveTerminalShell('linux', { SHELL: '/bin/bash' }, (candidate) => {
      return candidate === '/bin/bash'
    })

    expect(shell).toEqual({ file: '/bin/bash', args: ['-l'] })
  })
})
