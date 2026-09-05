import { expect, test } from 'vitest'
import { compareGitHubHead, githubBranches, GitHubRepositoryClient, initializeGit, parseGitHubLocation, commitGit } from '../../../../packages/repository/src/github'

test('comparison finds the newest server-known local ancestor and keeps the server merge base', async () => {
  const remote = { provider: 'github' as const, url: 'https://github.com/testing/writing', ref: 'feature/slides', commit: 'a'.repeat(40), tree: '4b825dc642cb6eb9a060e54bf8d69288fbee4904', files: [] }
  let state = initializeGit('/git', remote)
  for (let i = 0; i < 4; i++) state = (await commitGit(state, `Merge ${i}`, { name: 'Author', email: 'author@example.com' }, 1000 + i, 'b'.repeat(40))).state
  const known = state.commits[1].oid, base = 'c'.repeat(40), incoming = 'd'.repeat(40), calls: string[] = []
  const client = new GitHubRepositoryClient(async (input) => {
    const url = new URL(String(input)); calls.push(url.pathname)
    if (url.pathname.includes(`/compare/${known}...`)) return Response.json({ status: 'diverged', merge_base_commit: { sha: base } })
    if (state.commits.slice(0, 2).some((commit) => url.pathname.endsWith(`/commits/${commit.oid}`))) {
      return Response.json({ sha: known, commit: { tree: { sha: remote.tree } } })
    }
    return Response.json({}, { status: 404 })
  })
  expect(await compareGitHubHead(client, state, { location: parseGitHubLocation(remote.url), commit: incoming, tree: remote.tree, ref: remote.ref }, new AbortController().signal))
    .toEqual({ status: 'diverged', base, comparedHead: false })
  expect(calls.at(-1)).toContain(`${known}...${incoming}`)
  expect(calls.length).toBeLessThanOrEqual(5)
})

test('branch listing pages exact names and rejects invalid pagination before requesting', async () => {
  let calls = 0
  const client = new GitHubRepositoryClient(async (input) => {
    calls++; expect(new URL(String(input)).searchParams.get('page')).toBe('2')
    return Response.json([{ name: 'feature/中文 slides' }])
  })
  const signal = new AbortController().signal
  expect(await githubBranches(client, 'https://github.com/testing/writing', 2, signal)).toEqual({ names: ['feature/中文 slides'], more: false })
  await expect(githubBranches(client, 'https://github.com/testing/writing', 0, signal)).rejects.toThrow('Invalid branch page')
  expect(calls).toBe(1)
})
