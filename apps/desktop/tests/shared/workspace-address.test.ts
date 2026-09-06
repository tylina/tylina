import { expect, test } from 'vitest'
import { workspaceLinkAddress } from '@tylina/editor-host/workspace-links'
import { parseWorkspaceAddress, writeWorkspaceAddress, repositoryShareAddress } from '@tylina/editor-host/workspace-address'

test('remote share links do not point to files created only in the local working copy', () => {
  const shared = repositoryShareAddress({ target: { kind: 'local', id: 'local' }, main: 'new.typ', file: 'main.typ', view: 'split' },
    { provider: 'github', url: 'https://github.com/owner/repo', ref: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40),
      files: [{ path: 'main.typ', sha: 'c'.repeat(40), mode: '100644' }] })
  expect(shared.main).toBeNull()
  expect(shared.file).toBe('main.typ')
  expect(shared.target).toEqual({ kind: 'repository', url: 'https://github.com/owner/repo', ref: 'a'.repeat(40), provider: 'github' })
})

test('local addresses preserve deployment base and round-trip literal Unicode, percent and hash paths', () => {
  const address = { target: { kind: 'local', id: 'abc-123' }, main: '中文/main %23#.typ', file: 'data/50%.csv', view: 'split' } as const
  const url = writeWorkspaceAddress(new URL('https://tylina.github.io/app/?theme=system'), address)
  expect(url.pathname).toBe('/app/')
  expect(url.searchParams.get('theme')).toBe('system')
  expect(parseWorkspaceAddress(url)).toEqual(address)
})
test('addresses distinguish no main from an unspecified main and preserve slash-containing refs', () => {
  const url = writeWorkspaceAddress(new URL('https://example.com/tylina/?workspace=old'), {
    target: { kind: 'repository', url: 'https://github.com/owner/repo', ref: 'feature/new/slides' }, main: null
  })
  expect(url.searchParams.has('workspace')).toBe(false)
  expect(parseWorkspaceAddress(url)).toEqual({ target: { kind: 'repository', url: 'https://github.com/owner/repo', ref: 'feature/new/slides' }, main: null, file: undefined, view: undefined })
})
test.each(['workspace=a&repo=https://github.com/a/b', 'workspace=a&main=../secret.typ', 'workspace=a&main=%2Fsecret.typ',
  'workspace=a&main=a%5Cb.typ', 'workspace=a&file=x%00.typ', 'workspace=a&workspace=b', 'workspace=', 'workspace=a&view=unknown'])('rejects ambiguous or escaping address %s', (query) => {
  expect(() => parseWorkspaceAddress(new URL(`https://example.com/?${query}`))).toThrow()
})

test('GitLab share addresses retain the provider, instance, ref and explicit main independently of local identity', () => {
  const checkout = { provider: 'gitlab' as const, url: 'https://git.example.org/group/sub/project', ref: 'feature/slides',
    commit: 'd'.repeat(40), tree: 'b'.repeat(40), files: [{ path: 'examples/中文.typ', sha: 'c'.repeat(40), mode: '100644' as const }] }
  const address = repositoryShareAddress({ target: { kind: 'local', id: 'private-local-id' }, main: 'examples/中文.typ', view: 'slides' }, checkout)
  const url = writeWorkspaceAddress(new URL('https://tylina.github.io/app/'), address)
  expect(url.searchParams.get('provider')).toBe('gitlab')
  expect(url.searchParams.get('workspace')).toBeNull()
  expect(parseWorkspaceAddress(url)).toMatchObject({ target: { kind: 'repository', provider: 'gitlab', url: checkout.url, ref: checkout.commit }, main: 'examples/中文.typ', view: 'slides' })
})

test.each(['provider=unknown&repo=https://example.org/group/repo', 'provider=gitlab&workspace=local',
  'provider=gitlab&provider=github&repo=https://example.org/group/repo'])('rejects ambiguous provider identity: %s', (query) => {
  expect(() => parseWorkspaceAddress(new URL(`https://tylina.github.io/app/?${query}`))).toThrow()
})

test('explicit main/ref options override a link while retaining its provider, active file and view', () => {
  const linked = { target: { kind: 'repository' as const, provider: 'gitlab' as const, url: 'https://git.example.org/group/project', ref: 'old' },
    main: 'old.typ', file: 'chapter.typ', view: 'slides' as const }
  expect(workspaceLinkAddress({ id: 'request', url: 'https://tylina.github.io/app/', main: 'new.typ', ref: 'feature/slides' }, linked))
    .toEqual({ ...linked, target: { ...linked.target, ref: 'feature/slides' }, main: 'new.typ' })
  expect(workspaceLinkAddress({ id: 'request', url: 'https://tylina.github.io/app/', main: null }, linked).main).toBeNull()
  expect(workspaceLinkAddress({ id: 'request', url: 'https://tylina.github.io/app/' }, linked)).toEqual(linked)
})
