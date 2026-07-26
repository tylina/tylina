import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

const releaseWorkflowPath = fileURLToPath(
  new URL('../../../../../.github/workflows/release.yml', import.meta.url)
)
const adhocEntitlementsPath = fileURLToPath(
  new URL('../../../resources/entitlements.mac.adhoc.plist', import.meta.url)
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
