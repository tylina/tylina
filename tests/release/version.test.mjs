import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseReleaseVersion, assertUpstreamTrain, readReleaseTextVersion,
  setReleaseTextVersion } from '../../scripts/release-version.mjs'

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

test('current synchronized release rejects a different tag and obeys the formal-release guard', () => {
  const script = join(root, 'scripts/verify-release-version.mjs')
  const tag = execFileSync(process.execPath, [script, '--print-tag'], { encoding: 'utf8' }).trim()
  assert.match(tag, /^v\d+\.\d+\.\d+(?:-alpha\.\d+)?$/)
  assert.equal(spawnSync(process.execPath, [script, 'v999.999.999']).status, 1)
  const stable = spawnSync(process.execPath, [script, tag, '--stable'], { encoding: 'utf8' })
  assert.equal(stable.status, tag.includes('-alpha.') ? 1 : 0)
  if (tag.includes('-alpha.')) assert.match(stable.stderr, /requires a stable version/)
})
