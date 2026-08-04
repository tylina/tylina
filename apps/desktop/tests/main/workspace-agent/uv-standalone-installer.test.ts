import { describe, expect, test } from 'vitest'

import {
  createUvInstallerPlan
} from '../../../src/main/workspace-agent/uv-standalone-installer'

describe('uv standalone installer', () => {
  test('uses an unmanaged macOS installation without changing PATH', () => {
    expect(createUvInstallerPlan({
      platform: 'darwin',
      destinationDirectory: '/runtime/uv',
      temporaryDirectory: '/runtime/uv/.install-test',
      env: { PATH: '/usr/bin' }
    })).toMatchObject({
      url: 'https://astral.sh/uv/0.12.1/install.sh',
      command: '/bin/sh',
      args: ['/runtime/uv/.install-test/install.sh'],
      executablePath: '/runtime/uv/uv',
      env: {
        PATH: '/usr/bin',
        UV_UNMANAGED_INSTALL: '/runtime/uv',
        UV_NO_MODIFY_PATH: '1'
      }
    })
  })

  test('uses the versioned Windows installer and executable name', () => {
    expect(createUvInstallerPlan({
      platform: 'win32',
      destinationDirectory: 'C:\\runtime\\uv',
      temporaryDirectory: 'C:\\runtime\\uv\\install',
      env: {}
    })).toMatchObject({
      url: 'https://astral.sh/uv/0.12.1/install.ps1',
      command: 'powershell.exe',
      executablePath: 'C:\\runtime\\uv\\uv.exe',
      env: {
        UV_UNMANAGED_INSTALL: 'C:\\runtime\\uv',
        UV_NO_MODIFY_PATH: '1'
      }
    })
  })
})
