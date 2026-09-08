import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test, vi } from 'vitest'
import * as nodeWorkspace from '@tylina/node-runtime/workspace'
import { readPersistedDraftWorkspace, writePersistedDraftFile, writePersistedDraftFileIfCurrent,
  type PersistedDraftFile } from '../../../src/main/workspace-persistence/drafts'

const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true })
})
async function fixture() {
  const dirPath = await realpath(await mkdtemp(join(tmpdir(), 'tylina-draft-save-race-')))
  directories.push(dirPath)
  const rootPath = '/drafts/race', main = `${rootPath}/main.typ`
  const draft: PersistedDraftFile = { dirPath, metadataPath: join(dirPath, 'metadata.json'),
    metadata: { version: 1, kind: 'untitled', rootPath, mainFilePath: main,
      activeSourceFilePath: main, label: 'Research', title: null, updatedAt: 1 },
    files: [{ storagePath: join(dirPath, 'main.typ'), contents: '= Original' }], resources: [] }
  await writePersistedDraftFile(draft)
  const baseline = (await readPersistedDraftWorkspace(dirPath))!
  return { draft, baseline, main }
}
function beforePublication(effect: () => Promise<void>) {
  const create = nodeWorkspace.createNodeWorkspaceFileCommands
  vi.spyOn(nodeWorkspace, 'createNodeWorkspaceFileCommands').mockImplementation(root => {
    const commands = create(root)
    return { ...commands, apply: async (...args) => { await effect(); return commands.apply(...args) } }
  })
}

test('a source changed after baseline validation is not overwritten by the Draft transaction', async () => {
  const { draft, baseline, main } = await fixture()
  beforePublication(() => writeFile(draft.files[0].storagePath, '= External'))
  const workspace = { ...baseline, files: { [main]: { path: main, contents: '= Local' } } }
  expect(await writePersistedDraftFileIfCurrent({ baseline, workspace,
    draft: { ...draft, files: [{ ...draft.files[0], contents: '= Local' }] } })).toEqual({ status: 'conflict' })
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= External')
})

test('metadata-only saves also protect metadata changed after it was read', async () => {
  const { draft, baseline } = await fixture()
  const external = JSON.stringify({ ...draft.metadata, label: 'External title' })
  beforePublication(() => writeFile(draft.metadataPath, external))
  expect(await writePersistedDraftFileIfCurrent({ baseline, workspace: baseline,
    draft: { ...draft, metadata: { ...draft.metadata, label: 'Local title', updatedAt: 2 } } }))
    .toEqual({ status: 'conflict' })
  expect(await readFile(draft.metadataPath, 'utf8')).toBe(external)
})

test('invalid existing Draft metadata is not treated as a fresh empty Draft', async () => {
  const { draft, baseline } = await fixture()
  await writeFile(draft.metadataPath, 'Invalid metadata')
  expect(await writePersistedDraftFileIfCurrent({ draft, workspace: baseline, baseline: null })).toEqual({ status: 'conflict' })
  expect(await readFile(draft.metadataPath, 'utf8')).toBe('Invalid metadata')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
})
