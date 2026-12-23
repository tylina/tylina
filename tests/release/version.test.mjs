import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseReleaseVersion, assertUpstreamTrain, readReleaseTextVersion,
  setReleaseTextVersion, coreManifestPaths,
  lockstepPackageLockPaths, readPackageLockVersions,
  setPackageLockVersion, requiredReleaseInputPaths, setFirstPartyNativeEvidenceVersion } from '../../scripts/release-version.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
test('formal and local releases share the upstream train but use separate publishing channels', () => {
  assert.deepEqual(parseReleaseVersion('0.15.2'), {
    version: '0.15.2', train: '0.15', prerelease: false, channel: 'latest'
  })
  assert.deepEqual(parseReleaseVersion('0.15.3-alpha.2'), {
    version: '0.15.3-alpha.2', train: '0.15', prerelease: true, channel: 'alpha'
  })
  for (const version of ['v0.15.0', '0.15', '0.15.0-alpha.0', '0.15.0-alpha.01', '0.15.0-beta.1', '0.15.0+build', '00.15.0']) {
    assert.throws(() => parseReleaseVersion(version), /Invalid Tylina version/)
  }
})

test('both upstream major/minor versions must match, independently of their patch versions', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'tylina-version-'))
  try {
    mkdirSync(join(fixture, 'vendor/tinymist'), { recursive: true })
    writeFileSync(join(fixture, 'Cargo.toml'), '[patch.crates-io]\ntypst = { git = "https://example.invalid/typst", tag = "tinymist/v0.15.1" }\n')
    const tinymist = join(fixture, 'vendor/tinymist/Cargo.toml')
    writeFileSync(tinymist, '[workspace.package]\nversion = "0.15.6-rc1"\n')
    assert.doesNotThrow(() => assertUpstreamTrain(fixture, parseReleaseVersion('0.15.0-alpha.1')))
    assert.throws(() => assertUpstreamTrain(fixture, parseReleaseVersion('0.16.0')), /must match Typst/)
    writeFileSync(tinymist, '[workspace.package]\nversion = "0.16.0"\n')
    assert.throws(() => assertUpstreamTrain(fixture, parseReleaseVersion('0.15.0')), /must match Typst/)
  } finally { rmSync(fixture, { recursive: true, force: true }) }
})

test('Cargo release versions round-trip with LF and Windows CRLF', () => {
  const fixtures = [
    ['crates/tylina-tinymist/Cargo.toml', '[package]\nname = "tylina-tinymist"\nversion = "0.15.0-alpha.2"\nedition = "2024"\n'],
    ['Cargo.lock', '[[package]]\nname = "tylina-tinymist"\nversion = "0.15.0-alpha.2"\ndependencies = []\n']
  ]
  for (const newline of ['\n', '\r\n']) {
    for (const [path, fixture] of fixtures) {
      const text = fixture.replaceAll('\n', newline)
      assert.equal(readReleaseTextVersion(path, text), '0.15.0-alpha.2')
      const updated = setReleaseTextVersion(path, text, '0.15.0')
      assert.equal(updated, text.replace('0.15.0-alpha.2', '0.15.0'))
      assert.equal(readReleaseTextVersion(path, updated), '0.15.0')
    }
  }
})

test('the root version owner covers every lockstep surface but not content-versioned fonts', () => {
  const manifests = coreManifestPaths(root)
  for (const path of [
    'package.json',
    'apps/desktop/package.json',
    'apps/web/package.json',
    'packages/sdk/package.json',
    'packages/wasm-runtime/package.json',
    'packages/node-runtime/package.json',
    'integrations/npm-sdk/package.json',
    'integrations/tinymist-tylina/package.json',
    'integrations/website/package.json'
  ]) assert.ok(manifests.includes(path), `Missing lockstep manifest: ${path}`)
  assert.deepEqual(lockstepPackageLockPaths, [
    'integrations/tinymist-tylina/package-lock.json',
    'integrations/tylina-skill/package-lock.json',
    'integrations/website/package-lock.json'
  ])
  for (const path of lockstepPackageLockPaths) assert.ok(requiredReleaseInputPaths.includes(path))
  for (const path of [
    'integrations/tinymist-tylina/package.json',
    'integrations/dsh-tylina/bundle-wasm/package.json',
    'integrations/dsh-tylina/bundle-native/package.json',
    'integrations/tylina-skill/package.json',
    'integrations/tylina-skill/skills/catalog.json',
    'integrations/website/package.json'
  ]) assert.ok(requiredReleaseInputPaths.includes(path), `Missing release input: ${path}`)
  assert.ok(
    [...manifests, ...requiredReleaseInputPaths]
      .every((path) => !path.includes('font-assets') && !path.endsWith('web-resources.mjs')),
    'Content-versioned font assets must stay outside the root release owner'
  )
  for (const publishedArtifact of [
    'integrations/website/web-app.json',
    'integrations/website/public/updates/stable.json',
    'integrations/npm-sdk/web-resources.mjs'
  ]) {
    assert.ok(!requiredReleaseInputPaths.includes(publishedArtifact),
      `Published or content-versioned artifact must not be pre-bumped: ${publishedArtifact}`)
  }
})

test('npm lock metadata follows a release without changing dependency resolution', () => {
  const input = JSON.stringify({
    name: 'fixture',
    version: '0.15.1',
    lockfileVersion: 3,
    packages: {
      '': { name: 'fixture', version: '0.15.1', dependencies: { fflate: '0.8.3' } },
      'node_modules/fflate': { version: '0.8.3', integrity: 'sha512-example' }
    }
  })
  const output = setPackageLockVersion(input, '0.15.2')
  assert.deepEqual(readPackageLockVersions(output), { root: '0.15.2', package: '0.15.2' })
  const lock = JSON.parse(output)
  assert.deepEqual(lock.packages[''].dependencies, { fflate: '0.8.3' })
  assert.deepEqual(lock.packages['node_modules/fflate'], {
    version: '0.8.3', integrity: 'sha512-example'
  })
  assert.throws(
    () => setPackageLockVersion('{"lockfileVersion":3}', '0.15.2', 'broken/package-lock.json'),
    /Missing package version in broken\/package-lock\.json/u
  )
})

test('current synchronized release rejects a different tag and obeys the formal-release guard', () => {
  const script = join(root, 'scripts/verify-release-version.mjs')
  const tag = execFileSync(process.execPath, [script, '--print-tag'], { encoding: 'utf8' }).trim()
  assert.match(tag, /^v\d+\.\d+\.\d+(?:-alpha\.\d+)?$/)
  assert.equal(spawnSync(process.execPath, [script, 'v999.999.999']).status, 1)
  const stable = spawnSync(process.execPath, [script, tag, '--stable'], { encoding: 'utf8' })
  assert.equal(stable.status, tag.includes('-alpha.') ? 1 : 0)
  if (tag.includes('-alpha.')) assert.match(stable.stderr, /requires a stable version/)
})

test('first-party native notice evidence follows only a verified version bump', () => {
  const cargo = '[package]\nname = "tylina-tinymist"\nversion = "0.15.3-alpha.1"\nlicense = "MIT"\n'
  const license = 'original MIT license\n'
  const sha = text => createHash('sha256').update(text).digest('hex')
  const input = JSON.stringify([
    { firstParty: true, name: 'tylina-tinymist', version: '0.15.3-alpha.1', license: 'MIT',
      manifestPath: 'crates/tylina-tinymist/Cargo.toml', manifestSha256: sha(cargo),
      noticePath: 'LICENSE', noticeSha256Normalized: sha(license) },
    { name: 'third-party', version: '1.0.0' }
  ])
  for (const newline of ['\n', '\r\n']) {
    const current = cargo.replaceAll('\n', newline)
    const next = current.replace('0.15.3-alpha.1', '0.15.3')
    const result = JSON.parse(setFirstPartyNativeEvidenceVersion(input, current, next, license, '0.15.3'))
    assert.equal(result[0].version, '0.15.3')
    assert.equal(result[0].manifestSha256, sha(next.replaceAll('\r\n', '\n')))
    assert.deepEqual(result[1], JSON.parse(input)[1])
    assert.throws(() => setFirstPartyNativeEvidenceVersion(input, current, next + '# unrelated', license, '0.15.3'), /Only the first-party/)
    assert.throws(() => setFirstPartyNativeEvidenceVersion(input, current, next, license + '# unrelated', '0.15.3'), /does not match/)
  }
})
