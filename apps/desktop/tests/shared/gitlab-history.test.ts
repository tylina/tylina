import { expect, test, vi } from 'vitest'
import { GitLabRepositoryClient, gitlabHistory, gitlabReadCommit, gitlabBranches } from '../../../../packages/repository/src/gitlab'
import { gitBlobId, gitTreeObjects } from '../../../../packages/repository/src/objects'
const oid = 'a'.repeat(40), parent = 'b'.repeat(40), url = 'https://git.example.org/group/project'
const signal = () => new AbortController().signal
const metadata = { id: oid, parent_ids: [parent], authored_date: '2026-01-01T08:00:00+08:00', author_name: 'Writer', author_email: 'writer@example.org', message: 'A commit\n\nWith details.' }

test('history pages are anchored and do not eagerly download trees or file contents', async () => {
  const request = vi.fn(async (input: string | URL | Request) => {
    const request = new URL(String(input))
    expect(request.searchParams.get('ref_name')).toBe(oid)
    expect(request.searchParams.get('page')).toBe('2')
    return Response.json([metadata])
  })
  const result = await gitlabHistory(new GitLabRepositoryClient(request), url, oid, 2, signal())
  expect(result.commits[0]).toMatchObject({ oid, parents: [parent], timestamp: 1767225600, message: metadata.message })
  expect(result.commits[0]).not.toHaveProperty('tree')
  expect(request).toHaveBeenCalledTimes(1)
})

test('selected commits materialize real tree objects while preserving their full parent identities', async () => {
  const sha = await gitBlobId(new TextEncoder().encode('Main'))
  const files = [{ path: 'main.typ', sha, mode: '100644' as const }]
  const tree = await gitTreeObjects(files)
  const client = new GitLabRepositoryClient(async (input) => String(input).includes('/repository/tree?')
    ? Response.json([{ path: 'main.typ', id: sha, mode: '100644', type: 'blob' }]) : Response.json(metadata))
  const result = await gitlabReadCommit(client, url, oid, signal())
  expect(result.commit).toMatchObject({ oid, tree: tree.tree, parents: [parent] })
  expect(result.objects).toEqual(tree.objects)
  await expect(gitlabReadCommit(client, url, parent, signal())).rejects.toThrow('different commit')
})

test('invalid history, dates and pagination fail instead of inventing metadata', async () => {
  const client = new GitLabRepositoryClient(async () => Response.json([{ ...metadata, authored_date: 'invalid' }]))
  await expect(gitlabHistory(client, url, oid, 1, signal())).rejects.toThrow('date')
  await expect(gitlabBranches(client, url, 0, signal())).rejects.toThrow('page')
})

test('branch names remain exact, including slash and Unicode names', async () => {
  const client = new GitLabRepositoryClient(async () => Response.json([{ name: 'feature/中文' }]))
  expect(await gitlabBranches(client, url, 1, signal())).toEqual({ names: ['feature/中文'], more: false })
})
