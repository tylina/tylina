import { expect, test } from 'vitest'
import { commitGit, gitChanges, gitObject, initializeGit, stageGit, pushGitHub, GitHubHttp } from '../../../../packages/repository/src/github'

async function fixture() {
  const remote = { provider: 'github' as const, url: 'https://github.com/testing/project', ref: 'feature/writing', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: [] }
  const blob = await gitObject('blob', new TextEncoder().encode('\ufeffWriting\r\n'))
  const files = [{ path: '中文 %.typ', sha: blob.oid, mode: '100644' as const }]
  const state = stageGit(initializeGit('/git', remote), files, gitChanges([], files))
  const commit = await commitGit(state, 'Write a chapter', { name: 'Author', email: 'author@example.com' }, 1000)
  return { state: commit.state, blob }
}

test('publishes verified objects before a non-force branch update; credentials never enter object content', async () => {
  const { state, blob } = await fixture()
  const calls: { url: string; method: string; body: any }[] = []
  const http = new GitHubHttp(async (input, init) => {
    const url = String(input), body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, method: init?.method ?? 'GET', body })
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-credential')
    expect(init?.redirect).toBe('error')
    if (url.includes('/git/ref/')) return Response.json({ ref: 'refs/heads/feature/writing', object: { sha: state.remote!.commit } })
    const sha = url.endsWith('/blobs') ? blob.oid : url.endsWith('/trees') ? state.head.tree : state.head.commit
    return Response.json({ sha })
  }, () => ({ token: 'test-credential' }))
  await pushGitHub(http, state, async () => blob, new AbortController().signal)
  expect(calls.map((call) => call.method)).toEqual(['GET', 'POST', 'POST', 'POST', 'PATCH'])
  expect(calls.at(-1)?.body).toEqual({ sha: state.head.commit, force: false })
  expect(calls[1].body).toEqual({ content: Buffer.from(blob.bytes).toString('base64'), encoding: 'base64' })
  expect(calls[3].body.author).toEqual(calls[3].body.committer)
  expect(JSON.stringify(calls)).not.toContain('test-credential')
})

test('a moved remote branch is preserved and a completed push can be acknowledged without uploading twice', async () => {
  const { state, blob } = await fixture()
  const run = async (head: string) => {
    let writes = 0
    const http = new GitHubHttp(async (_input, init) => {
      if (init?.method) writes++
      return Response.json({ ref: 'refs/heads/feature/writing', object: { sha: head } })
    }, () => ({ token: 'test' }))
    const result = pushGitHub(http, state, async () => blob, new AbortController().signal)
    if (head === state.head.commit) await result
    else await expect(result).rejects.toThrow('remote branch has new commits')
    expect(writes).toBe(0)
  }
  await run('c'.repeat(40)); await run(state.head.commit!)
})

test('an unexpected object identity stops publication before updating a branch', async () => {
  const { state, blob } = await fixture()
  let patched = false
  const http = new GitHubHttp(async (input, init) => {
    if (init?.method === 'PATCH') patched = true
    return Response.json(String(input).includes('/git/ref/') ? { ref: 'refs/heads/feature/writing', object: { sha: state.remote!.commit } } : { sha: 'd'.repeat(40) })
  }, () => ({ token: 'test' }))
  await expect(pushGitHub(http, state, async () => blob, new AbortController().signal)).rejects.toThrow('different blob')
  expect(patched).toBe(false)
})
