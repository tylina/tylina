import { browserFileToolLocationsFromJson } from '../src/agent/tool-locations'
import { expect, test } from 'vitest'
import { journalEvent, journalSchema } from '../src/agent/journal'
import { createCanonicalToolInvocation } from '../src/agent/tool-invocation'

test('preserves mutation locations and restores readable invocation details', () => {
  const entry = journalSchema.parse({ kind: 'tool', id: 'edit-1', name: 'Edit file', input: '{}',
    invocation: createCanonicalToolInvocation('edit', {
      file_path: 'demo.typ', old_string: 'old', new_string: 'new'
    }),
    edit: true, status: 'completed', locations: [{ path: 'demo.typ', line: null }] })
  const event = journalEvent(entry, 'session', 1)
  expect(event).toMatchObject({ type: 'tool-call', kind: 'edit',
    locations: [{ path: 'demo.typ', line: null }], details: {
      input: expect.stringMatching(/Edit arguments:\nFile path: demo\.typ/u)
    } })
  expect(event).not.toMatchObject({ details: { input: '{}' } })
  expect(JSON.stringify(event)).not.toContain('old_string')
})

test('keeps the bounded legacy summary when canonical arguments are unavailable', () => {
  const entry = journalSchema.parse({
    kind: 'tool',
    id: 'legacy',
    name: 'Legacy tool',
    input: 'Readable legacy summary',
    edit: false,
    status: 'completed'
  })

  expect(journalEvent(entry, 'session', 1)).toMatchObject({
    type: 'tool-call',
    details: { input: 'Readable legacy summary' }
  })
})

test('only harness workspace file arguments can provide review locations', () => {
  expect(browserFileToolLocationsFromJson('edit', '{"file_path":"demo.typ"}')).toEqual([{ path: 'demo.typ', line: null }])
  expect(browserFileToolLocationsFromJson('tylina', '{"path":"demo.typ"}')).toEqual([])
  expect(browserFileToolLocationsFromJson('read', '{"file_path":"authoring.md","source":"skills"}')).toEqual([{ path: 'authoring.md', line: null }])
  expect(browserFileToolLocationsFromJson('edit', '{invalid')).toEqual([])
})
