import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

test('allows the same-origin bundled Quiver editor through the renderer CSP', () => {
  const index = readFileSync(new URL('../../../src/renderer/index.html', import.meta.url), 'utf8')
  const frameSource = index.match(/frame-src ([^;"]+)/u)?.[1] ?? ''
  expect(frameSource.split(/\s+/u)).toContain("'self'")
  expect(frameSource).toContain('https://ui.perfetto.dev')
})
