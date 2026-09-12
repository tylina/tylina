import type { Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** GitHub's HTTP boundary backed by real Git objects and real branch ancestry checks. */
export async function gitRemote(page: Page) {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-browser-git-'))
  const git = (args: string[], input?: Buffer | string) => execFileSync('git', ['-C', directory, ...args], { input }).toString().trim()
  git(['init', '-q', '-b', 'main'])
  git(['config', 'user.name', 'Git acceptance']); git(['config', 'user.email', 'git@example.com'])
  writeFileSync(join(directory, 'main.typ'), 'Remote writing.')
  git(['add', '.']); git(['commit', '-qm', 'Initial'])
  const commitInfo = (oid: string) => {
    const sha = git(['rev-parse', oid])
    const [name, email, date] = git(['show', '-s', '--format=%an%x00%ae%x00%aI', sha]).split('\0')
    const parents = git(['show', '-s', '--format=%P', sha]).split(' ').filter(Boolean).map((sha) => ({ sha }))
    const commit = { tree: { sha: git(['rev-parse', `${sha}^{tree}`]) }, author: { name, email, date },
      message: git(['show', '-s', '--format=%B', sha]) }
    return { sha, parents, commit }
  }
  const head = () => git(['rev-parse', 'refs/heads/main'])
  let loseNextPushResponse = false
  let writes = 0
  const route = 'https://api.github.com/**'
  await page.route(route, async (handler) => {
    const request = handler.request(), url = new URL(request.url())
    const path = decodeURIComponent(url.pathname), method = request.method()
    if (path === '/user') { await handler.fulfill({ json: { login: 'writer', id: 42, name: 'Writer' } }); return }
    if (!path.startsWith('/repos/testing/writing/')) { await handler.fallback(); return }
    try {
      const body = request.postDataJSON()
      if (method !== 'GET') writes++
      if (method === 'GET' && path.endsWith('/branches')) {
        const names = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads']).split('\n')
        const start = (Number(url.searchParams.get('page')) - 1) * 100
        await handler.fulfill({ json: names.slice(start, start + 100).map((name) => ({ name })) })
      } else if (method === 'GET' && path.includes('/compare/')) {
        const [base, incoming] = path.split('/compare/')[1].split('...')
        const ancestor = git(['merge-base', base, incoming])
        const status = base === incoming ? 'identical' : ancestor === base ? 'ahead' : ancestor === incoming ? 'behind' : 'diverged'
        await handler.fulfill({ json: { status, merge_base_commit: { sha: ancestor } } })
      } else if (method === 'GET' && path.endsWith('/commits')) {
        const size = Number(url.searchParams.get('per_page')), page = Number(url.searchParams.get('page'))
        const oids = git(['rev-list', `--max-count=${size}`, `--skip=${(page - 1) * size}`, url.searchParams.get('sha')!]).split('\n').filter(Boolean)
        await handler.fulfill({ json: oids.map(commitInfo) })
      } else if (method === 'GET' && path.includes('/git/commits/')) {
        const { sha, parents, commit } = commitInfo(path.split('/git/commits/')[1])
        await handler.fulfill({ json: { sha, parents, ...commit } })
      } else if (method === 'GET' && path.includes('/commits/')) {
        await handler.fulfill({ json: commitInfo(path.split('/commits/')[1]) })
      } else if (method === 'GET' && path.includes('/git/trees/')) {
        const tree = git(['ls-tree', '-r', '-l', '-z', path.split('/git/trees/')[1]]).split('\0').slice(0, -1).map((record) => {
          const tab = record.indexOf('\t'), [mode, type, sha, size] = record.slice(0, tab).split(/\s+/)
          return { path: record.slice(tab + 1), mode, type, sha, size: Number(size) }
        })
        await handler.fulfill({ json: { tree, truncated: false } })
      } else if (method === 'GET' && path.includes('/git/blobs/')) {
        await handler.fulfill({ body: execFileSync('git', ['-C', directory, 'cat-file', 'blob', path.split('/git/blobs/')[1]]), contentType: 'application/octet-stream' })
      } else if (method === 'GET' && path.endsWith('/git/ref/heads/main')) {
        await handler.fulfill({ json: { ref: 'refs/heads/main', object: { sha: head() } } })
      } else if (method === 'POST' && path.endsWith('/git/blobs')) {
        await handler.fulfill({ json: { sha: git(['hash-object', '-w', '--stdin'], Buffer.from(body.content, 'base64')) } })
      } else if (method === 'POST' && path.endsWith('/git/trees')) {
        git(['read-tree', body.base_tree])
        for (const file of body.tree) {
          if (file.sha === null) git(['update-index', '--force-remove', '--', file.path])
          else git(['update-index', '--add', '--cacheinfo', file.mode, file.sha, file.path])
        }
        await handler.fulfill({ json: { sha: git(['write-tree']) } })
      } else if (method === 'POST' && path.endsWith('/git/commits')) {
        const identity = (value: { name: string; email: string; date: string }) => `${value.name} <${value.email}> ${Date.parse(value.date) / 1000} +0000`
        const content = [`tree ${body.tree}`, ...body.parents.map((parent: string) => `parent ${parent}`),
          `author ${identity(body.author)}`, `committer ${identity(body.committer)}`, '', body.message].join('\n')
        await handler.fulfill({ json: { sha: git(['hash-object', '-w', '-t', 'commit', '--stdin'], content) } })
      } else if (method === 'PATCH' && path.endsWith('/git/refs/heads/main')) {
        if (body.force !== false) throw new Error('Force push must never be used')
        const before = head()
        git(['merge-base', '--is-ancestor', before, body.sha])
        git(['update-ref', 'refs/heads/main', body.sha, before])
        if (loseNextPushResponse) { loseNextPushResponse = false; await handler.fulfill({ status: 500, json: {} }) }
        else await handler.fulfill({ json: { ref: 'refs/heads/main', object: { sha: head() } } })
      } else await handler.fulfill({ status: 404, json: {} })
    } catch (error) { await handler.fulfill({ status: method === 'GET' ? 404 : 422, json: { message: String(error) } }) }
  })
  await page.route('https://raw.githubusercontent.com/testing/writing/**', async (handler) => {
    const segments = new URL(handler.request().url()).pathname.split('/').filter(Boolean).map(decodeURIComponent)
    await handler.fulfill({ body: execFileSync('git', ['-C', directory, 'show', `${segments[2]}:${segments.slice(3).join('/')}`]), contentType: 'application/octet-stream' })
  })
  return { git, head, writes: () => writes, loseResponse: () => { loseNextPushResponse = true },
    update(files: Record<string, string | Buffer | null>, branch = 'main') {
      const before = git(['rev-parse', `refs/heads/${branch}`])
      git(['read-tree', before])
      for (const [path, content] of Object.entries(files)) {
        if (content === null) git(['update-index', '--force-remove', '--', path])
        else git(['update-index', '--add', '--cacheinfo', '100644', git(['hash-object', '-w', '--stdin'], content), path])
      }
      const commit = git(['commit-tree', git(['write-tree']), '-p', before, '-m', 'Remote edit'])
      git(['update-ref', `refs/heads/${branch}`, commit, before]); return commit
    },
    advance() {
      const commit = git(['commit-tree', `${head()}^{tree}`, '-p', head(), '-m', 'Another writer'])
      git(['update-ref', 'refs/heads/main', commit, head()]); return commit
    },
    dispose() { rmSync(directory, { recursive: true, force: true }) }
  }
}
