import { browserFileToolLocationsFromJson } from '../../../../packages/browser-host/src/agent/tool-locations'
import { expect, test } from 'vitest'
import { journalEvent, journalSchema } from '../../../../packages/browser-host/src/agent/journal'

test('preserves mutation locations through saved journal validation and event projection', () => {
  const entry = journalSchema.parse({ kind: 'tool', id: 'edit-1', name: 'Edit file', input: '{}',
    edit: true, status: 'completed', locations: [{ path: 'demo.typ', line: null }] })
  expect(journalEvent(entry, 'session', 1)).toMatchObject({ type: 'tool-call', kind: 'edit',
    locations: [{ path: 'demo.typ', line: null }] })
})

test('only harness workspace file arguments can provide review locations', () => {
  expect(browserFileToolLocationsFromJson('edit', '{"path":"demo.typ"}')).toEqual([{ path: 'demo.typ', line: null }])
  expect(browserFileToolLocationsFromJson('tylina', '{"path":"demo.typ"}')).toEqual([])
  expect(browserFileToolLocationsFromJson('read', '{"path":"authoring.md","source":"skills"}')).toEqual([])
  expect(browserFileToolLocationsFromJson('edit', '{invalid')).toEqual([])
})
