import { expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { commitGit, gitChanges, gitObject, initializeGit, stageGit, unstageGit, gitIgnore } from '../../../../packages/repository/src/github'

const author = { name: 'Tylina test', email: 'test@example.com' }
const file = async (text: string, path = 'main.typ') => ({ path, sha: (await gitObject('blob', new TextEncoder().encode(text))).oid, mode: '100644' as const })

test('staging freezes the selected bytes and later editing stays outside the commit', async () => {
  let state = initializeGit('/drafts/git', null)
  const first = await file('First draft'), later = await file('Continued writing')
  state = stageGit(state, [first], gitChanges([], [first]))
  expect(gitChanges(state.index, [later])).toMatchObject([{ before: first.sha, after: later.sha }])
  const committed = await commitGit(state, 'First version', author, 1)
  expect(committed.state.head.files).toEqual([first])
  expect(gitChanges(committed.state.head.files, committed.state.index)).toEqual([])
  expect(gitChanges(committed.state.index, [later])).toMatchObject([{ after: later.sha }])
  expect(committed.state.commits[0].changes).toEqual([first])
  expect(unstageGit(state, ['main.typ']).index).toEqual([])
  expect(() => stageGit(initializeGit('/drafts/git', null), [later], gitChanges([], [first]))).toThrow('changed while')
})

test('deletions, binary changes, modes and a second commit retain their exact parent', async () => {
  let state = initializeGit('/drafts/git', null)
  const source = await file('\ufeff中文\r\n'), resource = await file('\0\x01\xff', 'font.bin')
  state = stageGit(state, [source, resource], gitChanges([], [source, resource]))
  const first = await commitGit(state, 'Initial', author, 1)
  state = stageGit(first.state, [resource], gitChanges(first.state.index, [resource]))
  const second = await commitGit(state, 'Remove source', author, 2)
  expect(second.state.commits[1].parents).toEqual([first.state.head.commit])
  expect(second.state.commits[1].changes).toEqual([{ path: 'main.typ', sha: null }])
  expect(unstageGit(state, ['main.typ']).index).toContainEqual(source)
  expect(gitChanges([resource], [{ ...resource, mode: '100755' }])).toMatchObject([{ kind: 'modified' }])
})

test('nested ignore rules agree with real Git, including parent exclusion, negation, case and spaces', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-git-ignore-'))
  const rules = [
    { path: '.gitignore', text: '*.tmp\noutput/\n!keep.tmp\nCase.typ\nspace\\ name.typ\n' },
    { path: 'chapters/.gitignore', text: '!chapter.tmp\n/local.typ\n' },
    { path: 'output/.gitignore', text: '!keep.typ\n' }
  ]
  const paths = ['draft.tmp', 'keep.tmp', 'chapters/draft.tmp', 'chapters/chapter.tmp', 'chapters/local.typ',
    'chapters/sub/local.typ', 'output/keep.typ', 'case.typ', 'Case.typ', 'space name.typ', '中文/章节.typ']
  try {
    execFileSync('git', ['init', '-q', directory])
    for (const rule of rules) { const path = join(directory, rule.path); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, rule.text) }
    const ignored = new Set(execFileSync('git', ['-C', directory, '-c', 'core.ignorecase=false', 'check-ignore', '--no-index', '-z', '--stdin'], { input: paths.join('\0') + '\0' }).toString().split('\0').slice(0, -1))
    const check = gitIgnore(rules)
    for (const path of paths) expect(check(path), path).toBe(ignored.has(path))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
