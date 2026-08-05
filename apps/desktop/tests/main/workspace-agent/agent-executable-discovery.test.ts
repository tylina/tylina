import { describe, expect, test, vi } from 'vitest'

import {
  createAgentExecutableEnvironment,
  resolveAgentExecutableSearchDirectories
} from '../../../src/main/workspace-agent/agent-executable-discovery'

describe('Agent executable discovery', () => {
  test('includes stable user tool directories and shallow NVM installs on macOS', async () => {
    const listDirectories = vi.fn(async (path: string) =>
      path === '/Users/test/.nvm/versions/node'
        ? ['v22.14.0', 'v24.16.0']
        : []
    )

    const directories = await resolveAgentExecutableSearchDirectories({
      env: { PATH: '/custom/bin:/usr/bin' },
      platform: 'darwin',
      homePath: '/Users/test',
      listDirectories
    })

    expect(directories).toEqual([
      '/custom/bin',
      '/usr/bin',
      '/Users/test/.local/bin',
      '/Users/test/.opencode/bin',
      '/Users/test/.bun/bin',
      '/Users/test/.cargo/bin',
      '/Users/test/.volta/bin',
      '/Users/test/.asdf/shims',
      '/Users/test/.local/share/mise/shims',
      '/Users/test/.local/share/pnpm',
      '/Users/test/Library/pnpm',
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/bin',
      '/Users/test/.nvm/versions/node/v24.16.0/bin',
      '/Users/test/.nvm/versions/node/v22.14.0/bin'
    ])
    expect(listDirectories).toHaveBeenCalledWith(
      '/Users/test/.nvm/versions/node'
    )
  })

  test('uses Windows user package-manager locations without POSIX paths', async () => {
    const directories = await resolveAgentExecutableSearchDirectories({
      env: {
        Path: 'C:\\Tools;C:\\Windows\\System32',
        APPDATA: 'C:\\Users\\test\\AppData\\Roaming',
        LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local',
        ChocolateyInstall: 'C:\\ProgramData\\chocolatey'
      },
      platform: 'win32',
      homePath: 'C:\\Users\\test',
      listDirectories: async () => []
    })

    expect(directories).toEqual(expect.arrayContaining([
      'C:\\Tools',
      'C:\\Windows\\System32',
      'C:\\Users\\test\\AppData\\Roaming\\npm',
      'C:\\Users\\test\\AppData\\Local\\Microsoft\\WinGet\\Links',
      'C:\\Users\\test\\scoop\\shims',
      'C:\\ProgramData\\chocolatey\\bin'
    ]))
    expect(directories).not.toContain('/usr/local/bin')
  })

  test('passes the same resolved search path to the Agent process', () => {
    const environment = createAgentExecutableEnvironment({
      env: { Path: 'C:\\Existing', KEEP: 'yes' },
      platform: 'win32',
      directories: ['C:\\Existing', 'C:\\Users\\test\\AppData\\Roaming\\npm']
    })

    expect(environment).toEqual({
      Path: 'C:\\Existing;C:\\Users\\test\\AppData\\Roaming\\npm',
      KEEP: 'yes'
    })
  })
})
