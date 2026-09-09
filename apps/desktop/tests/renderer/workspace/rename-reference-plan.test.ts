import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createPersistedWorkspaceRecord } from '../../../../../packages/editor/src/workspace/persistence-model'
import { applyRenameReferencePlan } from '../../../../../packages/editor/src/workspace/rename-reference-plan'
const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
  files: { '/workspace/main.typ': '#include "old.typ"\nUnchanged 😀\n' } })
const record = createPersistedWorkspaceRecord({ workspace, activeSourceFilePath: workspace.mainFilePath })
const edit = { range: { start: { line: 0, character: 10 }, end: { line: 0, character: 17 } }, newText: 'new.typ' }
test('provider ranges preserve all text outside the import path', () => {
  const next = applyRenameReferencePlan(record, workspace, { changes: { 'file:///workspace/main.typ': [edit] } })
  expect(next.files['/workspace/main.typ'].contents).toBe('#include "new.typ"\nUnchanged 😀\n')
  expect(record.files['/workspace/main.typ'].contents).toBe('#include "old.typ"\nUnchanged 😀\n')
})
test.each([
  { changes: { 'file:///outside/main.typ': [edit] } },
  { changes: { 'file:///workspace/main.typ': [edit, edit] } },
  { changes: { 'file:///workspace/main.typ': [{ ...edit, range: { start: { line: 99, character: 0 }, end: { line: 99, character: 1 } } }] } },
  { documentChanges: [{ kind: 'delete', uri: 'file:///workspace/main.typ' }] },
  { changes: { 'file:///workspace/main.typ': [{ ...edit, newText: null }] } }
])('rejects malformed, overlapping or external edits before changing source', receipt => {
  expect(() => applyRenameReferencePlan(record, workspace, receipt)).toThrow()
  expect(record.files['/workspace/main.typ'].contents).toBe('#include "old.typ"\nUnchanged 😀\n')
})

test('provider-only workspace references request admission before any source rewrite', async () => {
  const { RenameReferenceFilesNeeded } = await import('../../../../../packages/editor/src/workspace/rename-reference-plan')
  try {
    applyRenameReferencePlan(record, workspace, { changes: {
      'file:///workspace/main.typ': [edit], 'file:///workspace/other%20%23.typ': [edit]
    } })
    throw new Error('Expected admission')
  } catch (error) {
    expect(error).toBeInstanceOf(RenameReferenceFilesNeeded)
    expect((error as InstanceType<typeof RenameReferenceFilesNeeded>).paths).toEqual(['/workspace/other #.typ'])
  }
  expect(record.files['/workspace/main.typ'].contents).toBe('#include "old.typ"\nUnchanged 😀\n')
})
