// INTERNAL hosted-runner-only control. No distribution clearance or publication.
// The separate formal desktop-native-notices.mjs release gate is unchanged.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cp, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolvePackagedRuntime } from '../benchmarks/electron/packaged-runtime.mjs'
import { verifyNativeNoticeInventory } from '../integrations/npm-sdk/verify-native-notices.mjs'

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.GITHUB_REF !== 'refs/heads/maintenance/windows-installer-ci') {
  throw new Error('Internal notice inventory diagnostic requires the isolated installer branch on a hosted Windows runner')
}
const rootNoticeFiles = ['LICENSE', 'LICENSE-tinymist']

async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function stageDesktopNativeNotices(npmPath, runtimePath, { platform = process.platform } = {}) {
  await verifyNativeNoticeInventory(npmPath, { release: false })
  for (const base of ['tinymist', 'tylina-tinymist']) {
    const name = base + (platform === 'win32' ? '.exe' : '')
    assert.equal(
      await sha256(join(npmPath, 'runtime', name)),
      await sha256(join(runtimePath, name)),
      'Desktop native runtime does not match matching internal npm build: ' + name
    )
  }
  for (const name of rootNoticeFiles) {
    await cp(join(npmPath, name), join(runtimePath, name), { force: false, errorOnExist: true })
  }
  await cp(join(npmPath, 'licenses'), join(runtimePath, 'licenses'), {
    recursive: true,
    force: false,
    errorOnExist: true
  })
  await verifyDesktopNativeNotices(npmPath, runtimePath)
}

export async function verifyDesktopNativeNotices(npmPath, runtimePath) {
  await verifyNativeNoticeInventory(runtimePath, { release: false })
  for (const name of [...rootNoticeFiles, 'licenses/dependencies.json']) {
    const expected = await readFile(join(npmPath, name))
    const actual = await readFile(join(runtimePath, name))
    assert.ok(expected.length > 0 && actual.equals(expected), 'Desktop native notice mismatch: ' + name)
  }
  // Every referenced notice is independently hash-checked by the inventory verifier.
  // Do not compare packaged executable hashes here: signing may change them.
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRootPath = fileURLToPath(new URL('../', import.meta.url))
  const npmPath = join(repoRootPath, 'release/npm', `native-${process.platform}-${process.arch}`)
  if (process.argv[2] === 'stage') {
    await stageDesktopNativeNotices(npmPath, join(repoRootPath, 'artifacts/native'))
  } else if (process.argv[2] === 'verify') {
    const { resourcesPath } = resolvePackagedRuntime({ repoRootPath })
    await verifyDesktopNativeNotices(npmPath, join(resourcesPath, 'runtime'))
  } else {
    throw new Error('Expected stage or verify')
  }
}
