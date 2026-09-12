import type { Page } from '@playwright/test'
import { gitRemote } from './git-remote'

/** Reuse the native Git fixture while exposing GitLab's actual REST response shapes. */
export async function gitlabRemote(page: Page) {
  const repository = await gitRemote(page)
  const { git } = repository
  const requests: URL[] = []
  const project = 'https://git.example.org/group/sub/writing'
  const prefix = '/api/v4/projects/group/sub/writing'
  const commit = (ref: string) => {
    const id = git(['rev-parse', ref])
    const [author_name, author_email, authored_date] = git(['show', '-s', '--format=%an%x00%ae%x00%aI', id]).split('\0')
    return { id, author_name, author_email, authored_date, message: git(['show', '-s', '--format=%B', id]),
      parent_ids: git(['show', '-s', '--format=%P', id]).split(' ').filter(Boolean) }
  }
  await page.route('https://git.example.org/api/v4/**', async (route) => {
    const url = new URL(route.request().url()), path = decodeURIComponent(url.pathname)
    requests.push(url)
    try {
      if (path === prefix) { await route.fulfill({ json: { default_branch: 'main' } }); return }
      const suffix = path.slice(prefix.length)
      if (suffix.startsWith('/repository/commits/')) await route.fulfill({ json: commit(suffix.slice('/repository/commits/'.length)) })
      else if (suffix === '/repository/commits') {
        const size = Number(url.searchParams.get('per_page')), offset = (Number(url.searchParams.get('page')) - 1) * size
        const ids = git(['rev-list', `--max-count=${size}`, `--skip=${offset}`, url.searchParams.get('ref_name')!]).split('\n').filter(Boolean)
        await route.fulfill({ json: ids.map(commit) })
      } else if (suffix === '/repository/tree') {
        const entries = git(['-c', 'core.quotePath=false', 'ls-tree', '-rt', '-z', url.searchParams.get('ref')!]).split('\0').filter(Boolean).map((entry) => {
          const tab = entry.indexOf('\t'), [mode, type, id] = entry.slice(0, tab).split(' ')
          return { mode, type, id, path: entry.slice(tab + 1) }
        })
        const start = (Number(url.searchParams.get('page')) - 1) * 100
        await route.fulfill({ json: entries.slice(start, start + 100) })
      } else if (suffix === '/repository/branches') {
        await route.fulfill({ json: git(['for-each-ref', '--format=%(refname:short)', 'refs/heads']).split('\n').map((name) => ({ name })) })
      } else if (suffix.startsWith('/repository/blobs/') && suffix.endsWith('/raw')) {
        // Read native bytes directly; the convenience text helper trims command output.
        const oid = suffix.split('/').at(-2)!
        const content = git(['cat-file', '-s', oid])
        const { execFileSync } = await import('node:child_process')
        const directory = git(['rev-parse', '--absolute-git-dir'])
        const bytes = execFileSync('git', ['--git-dir', directory, 'cat-file', 'blob', oid])
        if (bytes.length !== Number(content)) throw new Error('Fixture blob size mismatch')
        await route.fulfill({ body: bytes, contentType: 'application/octet-stream' })
      } else await route.fulfill({ status: 404, json: {} })
    } catch { await route.fulfill({ status: 404, json: {} }) }
  })
  return { ...repository, project, requests }
}
