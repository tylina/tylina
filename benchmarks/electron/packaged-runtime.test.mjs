import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import test from 'node:test'

import {
  defaultPackagedExecutable,
  resolvePackagedRuntime
} from './packaged-runtime.mjs'

const repoRootPath = resolve('workspace', 'tylina')

test('resolves every release-matrix unpacked executable layout', () => {
  const cases = [
    ['darwin', 'arm64', ['release', 'mac-arm64', 'Tylina.app',
      'Contents', 'MacOS', 'Tylina']],
    ['darwin', 'x64', ['release', 'mac', 'Tylina.app',
      'Contents', 'MacOS', 'Tylina']],
    ['win32', 'arm64', ['release', 'win-arm64-unpacked', 'Tylina.exe']],
    ['win32', 'x64', ['release', 'win-unpacked', 'Tylina.exe']],
    ['linux', 'arm64', ['release', 'linux-arm64-unpacked', 'tylina']],
    ['linux', 'x64', ['release', 'linux-unpacked', 'tylina']]
  ]

  for (const [platform, arch, parts] of cases) {
    assert.equal(
      defaultPackagedExecutable(repoRootPath, { platform, arch }),
      join(repoRootPath, ...parts),
      `${platform}-${arch}`
    )
  }
})

test('resolves resources relative to the packaged executable', () => {
  assert.deepEqual(
    resolvePackagedRuntime({
      repoRootPath,
      platform: 'darwin',
      arch: 'x64',
      executable: '',
      resources: ''
    }),
    {
      executablePath: join(
        repoRootPath,
        'release',
        'mac',
        'Tylina.app',
        'Contents',
        'MacOS',
        'Tylina'
      ),
      resourcesPath: join(
        repoRootPath,
        'release',
        'mac',
        'Tylina.app',
        'Contents',
        'Resources'
      )
    }
  )
  assert.deepEqual(
    resolvePackagedRuntime({
      repoRootPath,
      platform: 'win32',
      arch: 'arm64',
      executable: '',
      resources: ''
    }),
    {
      executablePath: join(
        repoRootPath,
        'release',
        'win-arm64-unpacked',
        'Tylina.exe'
      ),
      resourcesPath: join(
        repoRootPath,
        'release',
        'win-arm64-unpacked',
        'resources'
      )
    }
  )
})
