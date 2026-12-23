import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PACKAGE_SIZE_LIMITS,
  createArtifactPrefix,
  createArtifactPrefixes,
  findUnexpectedAsarEntries,
  findUnexpectedResourceEntries,
  formatAuditReport,
  resolvePackageSizeLimit
} from '../../scripts/audit-desktop-package-size.mjs'

test('package audit follows electron-builder artifact platform names', () => {
  assert.equal(createArtifactPrefix({
    version: '0.3.0',
    platform: 'darwin',
    arch: 'arm64'
  }), 'Tylina-0.3.0-mac-arm64')
  assert.equal(createArtifactPrefix({
    version: '0.3.0',
    platform: 'win32',
    arch: 'x64'
  }), 'Tylina-0.3.0-win-x64')
})

test('package audit accepts electron-builder Linux x64 architecture aliases', () => {
  assert.deepEqual(createArtifactPrefixes({
    version: '0.3.1',
    platform: 'linux',
    arch: 'x64'
  }), [
    'Tylina-0.3.1-linux-x64',
    'Tylina-0.3.1-linux-x86_64',
    'Tylina-0.3.1-linux-amd64'
  ])
})

test('package audit budgets the intentional offline OCR and native payloads separately', () => {
  assert.equal(PACKAGE_SIZE_LIMITS.ocr, 42 * 1024 * 1024)
  assert.equal(PACKAGE_SIZE_LIMITS.nativeModules, 48 * 1024 * 1024)
  assert.equal(resolvePackageSizeLimit('appAsarUnpacked', 'win32'), 92 * 1024 * 1024)
  assert.equal(resolvePackageSizeLimit('appAsarUnpacked', 'darwin'), 92 * 1024 * 1024)
  assert.equal(resolvePackageSizeLimit('resources', 'linux'), 280 * 1024 * 1024)
})

test('the source and notice allowance is narrowly scoped to default Windows x64 resources', () => {
  const mib = 1024 * 1024
  assert.equal(resolvePackageSizeLimit('resources', 'win32', PACKAGE_SIZE_LIMITS, 'x64'), 282 * mib)
  assert.equal(resolvePackageSizeLimit('resources', 'win32', PACKAGE_SIZE_LIMITS, 'arm64'), 280 * mib)
  assert.equal(resolvePackageSizeLimit('resources', 'linux', PACKAGE_SIZE_LIMITS, 'x64'), 280 * mib)
  assert.equal(resolvePackageSizeLimit('resources', 'darwin', PACKAGE_SIZE_LIMITS, 'x64'), 280 * mib)
  assert.equal(resolvePackageSizeLimit('runtime', 'win32', PACKAGE_SIZE_LIMITS, 'x64'), 128 * mib)
  assert.equal(resolvePackageSizeLimit('installer', 'win32', PACKAGE_SIZE_LIMITS, 'x64'), 240 * mib)
  assert.equal(resolvePackageSizeLimit('resources', 'win32', { resources: 270 * mib }, 'x64'), 270 * mib)
})

test('package audit rejects a Codex runtime anywhere in resources', () => {
  assert.deepEqual(findUnexpectedResourceEntries([
    'agents/codex-acp/dist/index.js',
    'app.asar.unpacked/node_modules/node-pty/build/Release/pty.node',
    'app.asar.unpacked/node_modules/@openai/codex/bin/codex.js',
    'app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/codex'
  ]), [
    'app.asar.unpacked/node_modules/@openai/codex/bin/codex.js',
    'app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/codex'
  ])
})

test('package audit rejects build-only modules and source maps', () => {
  assert.deepEqual(findUnexpectedAsarEntries([
    '/out/main/index.js',
    '/node_modules/node-pty/lib/index.js',
    '/node_modules/@openai/codex/bin/codex.js',
    '/node_modules/monaco-editor/esm/vs/editor/editor.api.js',
    '/node_modules/zod/index.js.map'
  ]), [
    '/node_modules/@openai/codex/bin/codex.js',
    '/node_modules/monaco-editor/esm/vs/editor/editor.api.js',
    '/node_modules/zod/index.js.map'
  ])
})

test('package audit report exposes component and artifact sizes', () => {
  const report = formatAuditReport({
    platform: 'darwin',
    arch: 'arm64',
    sizes: {
      appAsar: 10 * 1024 * 1024,
      appAsarUnpacked: 20 * 1024 * 1024,
      ocr: 12 * 1024 * 1024,
      nativeModules: 8 * 1024 * 1024,
      runtime: 30 * 1024 * 1024,
      skills: 4 * 1024 * 1024,
      agents: 1 * 1024 * 1024,
      resources: 64 * 1024 * 1024
    },
    artifacts: [{ name: 'Tylina.dmg', size: 40 * 1024 * 1024 }],
    asarEntryCount: 120,
    violations: []
  })

  assert.match(report, /appAsar\s+10\.0 MiB/u)
  assert.match(report, /ocr\s+12\.0 MiB/u)
  assert.match(report, /nativeModules\s+8\.0 MiB/u)
  assert.match(report, /agents\s+1\.0 MiB/u)
  assert.match(report, /Tylina\.dmg\s+40\.0 MiB/u)
  assert.match(report, /Package size budgets passed\./u)
})
