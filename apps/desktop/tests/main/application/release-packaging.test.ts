import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

const releaseWorkflowPath = decodeURIComponent(
  new URL('../../../../../.github/workflows/release.yml', import.meta.url).pathname
)
const adhocEntitlementsPath = decodeURIComponent(
  new URL('../../../resources/entitlements.mac.adhoc.plist', import.meta.url).pathname
)

describe('desktop release packaging', () => {
  test('ad-hoc signs and verifies macOS bundles when release credentials are absent', () => {
    const workflow = readFileSync(releaseWorkflowPath, 'utf8')
    const entitlements = readFileSync(adhocEntitlementsPath, 'utf8')

    expect(workflow).toContain('-c.mac.identity=-')
    expect(workflow).toContain('codesign --verify --deep --strict')
    expect(entitlements).toContain('com.apple.security.cs.allow-jit')
    expect(entitlements).toContain('com.apple.security.cs.disable-library-validation')
  })
})
