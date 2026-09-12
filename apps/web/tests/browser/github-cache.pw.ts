import { expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'

test('GitHub reads refresh mutable refs and account identity despite a fresh browser HTTP cache', async ({ page }) => {
  const require = createRequire(import.meta.url)
  const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild')
  const runtime = transformSync(readFileSync(new URL('../../../../packages/repository/src/github-http.ts', import.meta.url), 'utf8'),
    { loader: 'ts', format: 'iife', globalName: 'GitHub' }).code
  let revision = 'a'.repeat(40), reads = 0
  const server = createServer((request, response) => {
    if (request.url === '/runtime.js') { response.writeHead(200, { 'Content-Type': 'application/javascript' }); response.end(runtime); return }
    if (request.url?.startsWith('/api/')) {
      reads++
      // The ordinary HTTP cache must stay enabled: Playwright routes disable it.
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' })
      response.end(JSON.stringify(request.url.endsWith('/user') ? { login: request.headers.authorization } : { sha: revision }))
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end('<!doctype html><script src="/runtime.js"></script>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const read = (path: string, token: string) => page.evaluate(async ({ path, token }) => {
    const api = new (window as any).GitHub.GitHubHttp((url: string, init: RequestInit) => fetch(`/api${new URL(url).pathname}`, init), () => ({ token }))
    return api.json(path, new AbortController().signal)
  }, { path, token })
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    const branch = '/repos/testing/writing/commits/main'
    expect((await read(branch, 'first-account')).sha).toBe(revision)
    revision = 'b'.repeat(40)
    expect((await read(branch, 'first-account')).sha).toBe(revision)
    expect((await read('/user', 'first-account')).login).toBe('Bearer first-account')
    expect((await read('/user', 'second-account')).login).toBe('Bearer second-account')
    expect(reads).toBe(4)
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())) }
})
