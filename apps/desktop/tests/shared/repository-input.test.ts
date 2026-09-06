import { expect, test } from 'vitest'
import { repositoryInputAddress } from '@tylina/editor-host/repository-input'
import { parseRepositoryLocation } from '../../../../packages/repository/src/location'
import { repositoryWorkspaceKey } from '@tylina/editor-host/workspace-address'

test('explicit platform and site resolve project paths without altering main/ref inputs', () => {
  expect(repositoryInputAddress('group/sub/project', 'gitlab', 'https://git.example.org:8443')).toEqual({ provider: 'gitlab', url: 'https://git.example.org:8443/group/sub/project' })
  expect(repositoryInputAddress('owner/repo', 'github')).toEqual({ provider: 'github', url: 'https://github.com/owner/repo' })
  expect(repositoryInputAddress('https://tylina.github.io/app/?workspace=local', 'link')).toEqual({ url: 'https://tylina.github.io/app/?workspace=local' })
})

test.each(['https://user:token@git.example.org', 'http://git.example.org', 'https://git.example.org/nested', 'https://git.example.org/?token=secret'])('rejects non-origin instance input: %s', (site) => {
  expect(() => repositoryInputAddress('group/project', 'gitlab', site)).toThrow()
})

test('absolute URLs must agree with the selected site and known repository platform', () => {
  expect(() => repositoryInputAddress('https://other.example.org/g/p', 'gitlab', 'https://git.example.org')).toThrow('selected site')
  expect(() => parseRepositoryLocation('https://github.com/group/project', 'gitlab')).toThrow('different platform')
  expect(() => parseRepositoryLocation('https://git.example.org/group/project')).toThrow('Choose')
  expect(parseRepositoryLocation('https://git.example.org/group/project', 'gitlab').provider).toBe('gitlab')
  expect(parseRepositoryLocation('https://gitlab.com/group/project').provider).toBe('gitlab')
})

test('provider-specific identities retain existing GitHub working-copy keys', () => {
  expect(repositoryWorkspaceKey('https://github.com/g/p', 'main', 'github')).toBe(JSON.stringify(['https://github.com/g/p', 'main']))
  expect(repositoryWorkspaceKey('https://git.example.org/g/p', 'main', 'gitlab')).not.toBe(repositoryWorkspaceKey('https://git.example.org/g/p', 'main', 'github'))
})

test('runtime provider input cannot fall through to a different adapter', () => {
  expect(() => parseRepositoryLocation('https://git.example.org/g/p', 'unknown' as never)).toThrow('Unknown')
})
