import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

/** Shared source identity for native LSP, sidecar, and browser compiler builds. */
export function tinymistSource(repoRoot) {
  const sourceRoot = join(repoRoot, 'vendor/tinymist')
  if (!existsSync(join(sourceRoot, 'Cargo.toml'))) {
    throw new Error('Initialize Tinymist with: git submodule update --init --recursive')
  }
  const git = (...args) => execFileSync('git', ['-C', sourceRoot, ...args])
  const revision = git('rev-parse', 'HEAD').toString().trim()
  const diff = git('diff', '--binary', 'HEAD', '--', 'Cargo.toml', 'Cargo.lock', 'crates')
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z', '--', 'crates')
    .toString().split('\0').filter(Boolean).sort()
  const hash = createHash('sha256').update(diff)
  for (const path of untracked) hash.update(path).update('\0').update(readFileSync(join(sourceRoot, path)))
  const identity = diff.length || untracked.length
    ? `${revision}-${hash.digest('hex').slice(0, 16)}`
    : revision
  return { sourceRoot, revision, identity }
}
