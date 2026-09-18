import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import type { ManagedSkillService } from '@tylina/agent-tools/managed-skills'
import {
  createTylinaMcpAppControlClient,
  createTylinaMcpAppControlServer
} from '../../../src/main/workspace-agent/tylina-mcp-app-control'
import {
  normalizeManagedSkillControlResult
} from '../../../src/main/workspace-agent/tylina-mcp-managed-skills'

describe('Tylina MCP managed Skill control', () => {
  test('lists and reads only through the session workspace identity', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-managed-skill-'))
    const workspaceIdentityPath = '/drafts/research'
    const revision = 'revision-1'
    const listActive = vi.fn(async () => [{
      scope: 'workspace' as const,
      id: 'lab-policy',
      workspaceRootPath: workspaceIdentityPath,
      description: 'Apply reviewed laboratory writing conventions.',
      revision,
      trusted: true,
      enabled: true,
      fileCount: 2,
      totalBytes: 100
    }])
    const readResource = vi.fn(async () => new TextEncoder().encode(
      '---\nname: lab-policy\ndescription: Policy.\n---\n'
    ))
    const managedSkills = {
      listActive,
      readResource
    } as unknown as ManagedSkillService
    const server = createTylinaMcpAppControlServer({
      rendererControl: { request: vi.fn(), dispose: vi.fn() },
      managedSkills
    })

    try {
      const client = createTylinaMcpAppControlClient(await server.createSession({
        rootPath,
        workspaceIdentityPath
      }))
      await expect(client.listManagedSkills()).resolves.toEqual([{
        id: 'lab-policy',
        scope: 'workspace',
        path: 'workspace/lab-policy/SKILL.md',
        description: 'Apply reviewed laboratory writing conventions.'
      }])
      expect(listActive).toHaveBeenCalledWith(workspaceIdentityPath)

      await expect(client.readManagedSkillResource(
        'workspace/lab-policy/SKILL.md'
      )).resolves.toMatchObject({
        available: true,
        path: 'workspace/lab-policy/SKILL.md',
        mediaType: 'text/markdown',
        content: expect.stringContaining('name: lab-policy')
      })
      expect(readResource).toHaveBeenCalledWith(
        workspaceIdentityPath,
        'workspace/lab-policy/SKILL.md'
      )
      await expect(client.readManagedSkillResource('../outside.md')).rejects.toThrow(
        'Invalid control request'
      )
    } finally {
      await server.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  })

  test('rejects duplicate catalog paths and inconsistent resource metadata', () => {
    const entry = {
      id: 'lab-policy',
      scope: 'workspace',
      path: 'workspace/lab-policy/SKILL.md',
      description: 'Apply reviewed laboratory writing conventions.'
    }
    expect(normalizeManagedSkillControlResult({
      kind: 'list-managed-skills',
      skills: [entry, entry]
    })).toBeNull()
    expect(normalizeManagedSkillControlResult({
      kind: 'read-managed-skill-resource',
      result: {
        available: true,
        path: 'workspace/lab-policy/SKILL.md',
        mediaType: 'application/json',
        bytes: 1,
        content: 'x'
      }
    })).toBeNull()
  })
})
