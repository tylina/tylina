import { expect, test } from 'vitest'

import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'

test('layout verification names the shared page-count command', () => {
  const instructions = createTylinaMcpSessionInstructions(
    'Keep Typst source canonical.',
    'memory'
  )
  expect(instructions).toContain(
    'Use render.summary and render.page when layout or visual details need inspection'
  )
  expect(instructions).toContain(
    'use skill.list only when no exact path is known'
  )
  expect(instructions).toContain(
    'all earlier validation and page receipts are stale'
  )
  expect(instructions).toContain(
    'read it and wait for its result before downstream discovery or mutation'
  )
  expect(instructions).toContain(
    'If a call depends on another result, emit only the prerequisite call and wait for its result'
  )
  expect(instructions).toContain(
    'do not re-render an unchanged page merely because later requests omit the image bytes'
  )
  expect(instructions).toContain(
    'Do not bypass a rejected complete edit with allow_compile_errors'
  )
})
