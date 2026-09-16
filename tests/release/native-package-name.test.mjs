import assert from 'node:assert/strict'
import test from 'node:test'

import { nativePackageName } from '../../integrations/npm-sdk/native.mjs'

test('native runtime package names preserve the published Windows x64 scope', () => {
  assert.equal(nativePackageName('win32', 'x64'), '@orangex4/tylina-native-win32-x64')
  assert.equal(nativePackageName('win32', 'arm64'), 'tylina-native-win32-arm64')
  assert.equal(nativePackageName('darwin', 'arm64'), 'tylina-native-darwin-arm64')
  assert.equal(nativePackageName('linux', 'x64'), 'tylina-native-linux-x64')
})
