import { browserFileToolLocationsFromJson } from '../src/agent/tool-locations'
import { expect, test } from 'vitest'
import { journalEvent, journalSchema } from '../src/agent/journal'

test('preserves mutation locations through saved journal validation and event projection', () => {
  const entry = journalSchema.parse({ kind: 'tool', id: 'edit-1', name: 'Edit file', input: '{}',
    edit: true, status: 'completed', locations: [{ path: 'demo.typ', line: null }] })
  expect(journalEvent(entry, 'session', 1)).toMatchObject({ type: 'tool-call', kind: 'edit',
    locations: [{ path: 'demo.typ', line: null }] })
})

test('only harness workspace file arguments can provide review locations', () => {
  expect(browserFileToolLocationsFromJson('edit', '{"file_path":"demo.typ"}')).toEqual([{ path: 'demo.typ', line: null }])
  expect(browserFileToolLocationsFromJson('tylina', '{"path":"demo.typ"}')).toEqual([])
  expect(browserFileToolLocationsFromJson('read', '{"file_path":"authoring.md","source":"skills"}')).toEqual([{ path: 'authoring.md', line: null }])
  expect(browserFileToolLocationsFromJson('edit', '{invalid')).toEqual([])
})
