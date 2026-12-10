import { test } from 'node:test'
import assert from 'node:assert/strict'
import { releaseReadiness } from '../verify-release-deps.mjs'
import manifestTemplate from '../package.json' with { type: 'json' }

test('release metadata gate requires exact matching MIT registry artifacts on six platforms', () => {
  const version = '0.15.3-alpha.1'
  const manifest = {
    private: false, license: 'MIT', dependencies: { 'tylina-sdk': version },
    optionalDependencies: Object.fromEntries(Object.keys(manifestTemplate.optionalDependencies).map(name => [name, version]))
  }
  const lock = { packages: Object.fromEntries(['tylina-sdk', ...Object.keys(manifest.optionalDependencies)].map(name =>
    [`node_modules/${name}`, { version, license: 'MIT', integrity: 'sha512-' + Buffer.alloc(64).toString('base64'), resolved: 'https://registry.npmjs.org/example/-/example.tgz' }])) }
  assert.deepEqual(releaseReadiness(manifest, lock), [])
  const changed = structuredClone(manifest)
  changed.private = true
  changed.dependencies['tylina-sdk'] = '^0.15.3'
  assert.ok(releaseReadiness(changed, lock).some(issue => issue.includes('private')))
  assert.ok(releaseReadiness(changed, lock).some(issue => issue.includes('exact')))
  const bad = structuredClone(lock)
  bad.packages['node_modules/tylina-sdk'].license = 'UNLICENSED'
  delete bad.packages['node_modules/tylina-native-darwin-arm64']
  const problems = releaseReadiness(manifest, bad)
  assert.ok(problems.some(issue => issue.includes('tylina-sdk: locked license is UNLICENSED')))
  assert.ok(problems.some(issue => issue.includes('tylina-native-darwin-arm64: lock')))
  assert.ok(problems.some(issue => issue.includes('tylina-native-darwin-arm64: require')))
})
