import { expect, test } from 'vitest'
import { commitGit, gitChanges, gitObject, initializeGit, stageGit, pushGitHub, GitHubHttp } from '../../../../packages/repository/src/github'
import { mergeGitTrees, resolveGitTreeMerge } from '../../../../packages/repository/src/merge'
import { materializeGitFiles } from '../../../../packages/browser-host/src/git/materialize'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

test('an edited merge draft retains clean changes, BOM and CRLF without modifying any input object', async () => {
  const objects = new Map<string, Uint8Array<ArrayBuffer>>()
  const file = async (text: string) => {
    const object = await gitObject('blob', new TextEncoder().encode(text)); objects.set(object.oid, object.bytes)
    return { path: 'main.typ', mode: '100644' as const, sha: object.oid }
  }
  const base = '\ufeffStart\r\nMiddle\r\nLast\r\n'
  const plan = await mergeGitTrees({ base: [await file(base)], local: [await file(base.replace('Start', 'Our start'))],
    remote: [await file(base.replace('Start', 'Their start').replace('Last', 'Their last'))] }, async (oid) => objects.get(oid)!, new AbortController().signal)
  expect(plan.conflicts[0].suggestion).toBe(base.replace('Start', 'Our start').replace('Last', 'Their last'))
  const text = plan.conflicts[0].suggestion!.replace('Our start', 'Resolved start')
  const result = await resolveGitTreeMerge(plan, { 'main.typ': { text } })
  expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(result.objects.at(-1)!.bytes)).toBe(text)
  expect(plan.objects).toEqual([])
  expect(result.files[0].sha).toBe((await gitObject('blob', new TextEncoder().encode(text))).oid)
})

test('pending commits keep their parent trees when a merge advances the acknowledged remote', async () => {
  const old = { provider: 'github' as const, url: 'https://github.com/testing/writing', ref: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: [] }
  const blob = await gitObject('blob', new TextEncoder().encode('Local writing'))
  const files = [{ path: 'main.typ', sha: blob.oid, mode: '100644' as const }]
  const author = { name: 'Author', email: 'author@example.com' }
  const local = (await commitGit(stageGit(initializeGit('/git', old), files, gitChanges([], files)), 'Local', author, 1000)).state
  const remote = { ...old, commit: 'c'.repeat(40), tree: 'd'.repeat(40) }
  const merged = (await commitGit({ ...local, remote }, 'Merge', author, 1001, remote.commit)).state
  expect(merged.commits[1].parents).toEqual([local.head.commit, remote.commit])
  const bases: string[] = []
  let commitIndex = 0
  await pushGitHub(new GitHubHttp(async (input, init) => {
    const url = String(input), body = init?.body && JSON.parse(String(init.body))
    if (url.includes('/git/ref/')) return Response.json({ ref: 'refs/heads/main', object: { sha: remote.commit } })
    if (url.endsWith('/trees')) { bases.push(body.base_tree); return Response.json({ sha: merged.commits[commitIndex].tree }) }
    if (url.endsWith('/commits')) return Response.json({ sha: merged.commits[commitIndex++].oid })
    return Response.json({ sha: blob.oid })
  }, () => ({ token: 'fixture' })), merged, async () => blob, new AbortController().signal)
  expect(bases).toEqual([old.tree])
})

test('Git materialization changes entry types, retains ignored files and refuses untracked collisions', async () => {
  const workspace: PersistedWorkspaceRecord = { rootPath: '/git', rootAccess: 'memory', mainFilePath: '/git/main.typ', activeSourceFilePath: '/git/main.typ',
    files: { '/git/main.typ': { path: '/git/main.typ', contents: 'Text' }, '/git/cache.tmp': { path: '/git/cache.tmp', contents: 'Untracked' } },
    resources: {}, folders: [] }
  const old = { path: 'main.typ', mode: '100644' as const, sha: (await gitObject('blob', new TextEncoder().encode('Text'))).oid }
  const object = await gitObject('blob', new Uint8Array([0, 1, 255]))
  const next = await materializeGitFiles(workspace, [old], [{ ...old, sha: object.oid }], async () => object.bytes, new AbortController().signal)
  expect(next.files['/git/main.typ']).toBeUndefined()
  expect(next.mainFilePath).toBeNull()
  expect(next.resources['/git/main.typ'].contentsBase64).toBe('AAH/')
  expect(next.files['/git/cache.tmp'].contents).toBe('Untracked')
  await expect(materializeGitFiles(workspace, [old], [{ ...old, path: 'cache.tmp', sha: object.oid }], async () => object.bytes, new AbortController().signal)).rejects.toThrow('untracked')
  expect(workspace.files['/git/main.typ'].contents).toBe('Text')
})
