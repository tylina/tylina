import { expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GitLabRepositoryClient } from '../../../../packages/repository/src/gitlab'

/** Opt-in network acceptance. Compare API downloads against a separate native Git fetch of the exact commit. */
test.runIf(process.env.TYLINA_GITLAB_LIVE === '1')('GitLab public checkout matches the native Git tree and every blob byte', async () => {
  const url = 'https://gitlab.com/nathan-ed/typst-package-taskize'
  const client = new GitLabRepositoryClient(), signal = AbortSignal.timeout(120_000)
  const revision = await client.resolve({ url }, signal)
  const result = await client.checkout(revision, { files: 512, fileBytes: 8 * 1024 * 1024, totalBytes: 32 * 1024 * 1024 }, signal)
  const root = mkdtempSync(join(tmpdir(), 'tylina-gitlab-live-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 })
  try {
    git('init', '-q')
    git('fetch', '-q', '--depth=1', url, revision.commit)
    expect(git('rev-parse', 'FETCH_HEAD^{tree}').toString().trim()).toBe(result.checkout.tree)
    for (const file of result.files) expect(file.bytes).toEqual(new Uint8Array(git('show', `${revision.commit}:${file.path}`)))
    expect(result.files.some((file) => file.path.endsWith('.typ'))).toBe(true)
  } finally { rmSync(root, { recursive: true, force: true }) }
}, 180_000)
