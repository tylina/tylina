import { describe, expect, test } from 'vitest'

import {
  clampAgentDockWidth,
  createDefaultAgentDockWidth
} from '../../../../../packages/editor/src/workspace-agent/dock-model'

describe('workspace agent dock model', () => {
  test('uses a compact editor sidebar width', () => {
    expect(createDefaultAgentDockWidth(900)).toBe(320)
    expect(createDefaultAgentDockWidth(1440)).toBe(403)
    expect(createDefaultAgentDockWidth(2400)).toBe(440)
  })

  test('keeps document space when a right-side terminal is also open', () => {
    expect(clampAgentDockWidth(380, 900, 325)).toBe(275)
    expect(clampAgentDockWidth(420, 1440, 384)).toBe(420)
    expect(clampAgentDockWidth(800, 1440, 384)).toBe(440)
  })
})
