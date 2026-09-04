import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createDesktopRuntimeBuildEnvironment,
  DESKTOP_RUNTIME_BUILD_REVISION
} from '../../scripts/runtime-build-profile.mjs'

test('desktop runtime release builds use the size profile', () => {
  assert.match(DESKTOP_RUNTIME_BUILD_REVISION, /^size-optimized-v\d+$/u)
  assert.deepEqual(createDesktopRuntimeBuildEnvironment({ PATH: '/bin' }), {
    PATH: '/bin',
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '1',
    CARGO_PROFILE_RELEASE_LTO: 'thin',
    CARGO_PROFILE_RELEASE_PANIC: 'abort',
    CARGO_PROFILE_RELEASE_STRIP: 'symbols'
  })
})
