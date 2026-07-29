import { describe, expect, test } from 'vitest'

import {
  normalizeWorkspaceAgentToolLocations
} from '../../../src/main/workspace-agent/tool-locations'

describe('workspace Agent tool locations', () => {
  test('projects native Draft paths onto the canonical virtual workspace', () => {
    const cwd = '/Users/example/Library/Application Support/Tylina/v1/drafts/draft-1'

    expect(normalizeWorkspaceAgentToolLocations(
      [{
        path: `${cwd}/main.typ`,
        line: 12
      }],
      undefined,
      {
        cwd,
        workspaceRootPath: '/drafts/draft-1'
      }
    )).toEqual([{
      path: '/drafts/draft-1/main.typ',
      line: 12
    }])
  })

  test('projects relative locations without changing external native paths', () => {
    const context = {
      cwd: '/workspace',
      workspaceRootPath: '/drafts/draft-1'
    }

    expect(normalizeWorkspaceAgentToolLocations(
      [
        { path: 'chapters/intro.typ' },
        { path: '/outside/reference.typ' }
      ],
      undefined,
      context
    )).toEqual([
      {
        path: '/drafts/draft-1/chapters/intro.typ',
        line: null
      },
      {
        path: '/outside/reference.typ',
        line: null
      }
    ])
  })

  test('projects Windows native paths independently of the host platform', () => {
    expect(normalizeWorkspaceAgentToolLocations(
      [{
        path: String.raw`C:\Users\example\AppData\Roaming\Tylina\v1\drafts\draft-1\main.typ`
      }],
      undefined,
      {
        cwd: String.raw`C:\Users\example\AppData\Roaming\Tylina\v1\drafts\draft-1`,
        workspaceRootPath: '/drafts/draft-1'
      }
    )).toEqual([{
      path: '/drafts/draft-1/main.typ',
      line: null
    }])
  })

  test('preserves locations that already use the canonical workspace identity', () => {
    expect(normalizeWorkspaceAgentToolLocations(
      [{ path: '/drafts/draft-1/main.typ' }],
      undefined,
      {
        cwd: '/physical/draft-1',
        workspaceRootPath: '/drafts/draft-1'
      }
    )).toEqual([{
      path: '/drafts/draft-1/main.typ',
      line: null
    }])
  })
})
