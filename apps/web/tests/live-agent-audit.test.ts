import { describe, expect, test } from 'vitest'

import {
  auditWebLiveAgentSessionLog,
  isReadableToolCardSummary,
  selectDeepSeekFlashModel,
  WEB_LIVE_AGENT_CASES
} from './live-agent-audit'

function canonicalInvocation(name: string, input: unknown) {
  return {
    name,
    argumentsJson: JSON.stringify(input),
    truncated: false,
    omissions: []
  }
}

function completeLimits() {
  return {
    byteBudget: 4 * 1024 * 1024,
    truncated: false,
    omittedEntries: 0,
    truncatedFields: 0,
    omittedInvocations: 0,
    omittedInvocationValues: 0
  }
}

describe('optional Web live Agent audit contract', () => {
  test('keeps full-domain explicitly selected Skill scenarios', () => {
    expect(WEB_LIVE_AGENT_CASES).toHaveLength(20)
    expect(WEB_LIVE_AGENT_CASES.map(({ skillId }) => skillId))
      .toEqual([
        'engrave-music',
        'build-chart',
        'write-pseudocode',
        'build-diagram',
        'write-book',
        'quick-slides',
        'create-exam',
        'write-cv',
        'create-poster',
        'audit-citations',
        'write-scientific-document',
        'typeset-linguistics',
        'write-office-document',
        'write-thesis',
        'clarify-table',
        'engrave-music',
        'engrave-music',
        'write-office-document',
        'write-academic-paper',
        'write-academic-paper'
      ])
    expect(WEB_LIVE_AGENT_CASES[0]?.prompt).toBe('写一个小星星乐谱')
    for (const testCase of WEB_LIVE_AGENT_CASES) {
      if (testCase.mutationExpectation === 'forbidden') {
        expect(testCase.requiredCommands).toContain('read')
      }
      expect(testCase.requiredCommands.includes('skill.read'))
        .toBe(testCase.requiredResourcePaths.length > 0)
      if (testCase.mutationExpectation === 'required') {
        expect(testCase.requiredCommands).toEqual(expect.arrayContaining([
          'document.validate', 'render.summary', 'render.page'
        ]))
      }
    }
    expect(WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'quick-slides')?.prompt)
      .toContain('anthropic')
    expect(WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'quick-slides')
      ?.requiredWorkspaceReadPaths).toEqual(['demo.typ'])
    expect(WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'create-exam')?.prompt)
      .toContain('two-page Chinese')
    expect(WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'ieee-paper-blank')?.prompt)
      .toContain('用 charged-ieee IEEE 模板写论文')
    expect(WEB_LIVE_AGENT_CASES.find(({ id }) =>
      id === 'ieee-paper-existing'
    )?.target).toBe('document')
  })

  test('selects only a model id actually returned with flash in its name', () => {
    expect(selectDeepSeekFlashModel({
      data: [{ id: 'deepseek-chat' }, { id: 'deepseek-v4-flash' }]
    })).toBe('deepseek-v4-flash')
    expect(() => selectDeepSeekFlashModel({ data: [{ id: 'deepseek-chat' }] }))
      .toThrow(/refuses to substitute another model/u)
    expect(() => selectDeepSeekFlashModel({ models: [] }))
      .toThrow(/invalid model list/u)
  })

  test('accepts a sanitized successful music log with required tool evidence', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const model = 'deepseek-v4-flash'
    const tools = testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool',
      id: `resource-${index}`,
      title: 'Read Skill resource',
      arguments: `Command: skill.read\nPath: ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read the requested resource.',
      status: 'completed',
      mutatesWorkspace: false,
      locations: []
    }))
    tools.push({
      kind: 'tool', id: 'edit', title: 'Edit main.typ', arguments: 'main.typ',
      canonicalInvocation: canonicalInvocation('edit', {
        file_path: 'main.typ', old_string: '', new_string: '= Score'
      }),
      result: 'Edited main.typ.', status: 'completed', mutatesWorkspace: true,
      locations: []
    })
    for (const command of [
      'document.validate', 'render.summary', 'render.page'
    ]) tools.push({
      kind: 'tool', id: command, title: command,
      arguments: `Command: ${command}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command,
        args: command === 'render.page' ? { page: 1, ppi: 144 } : {}
      }),
      result: command === 'render.page'
        ? 'Rendered page 1.\n\nImage delivery: included 1 image in the model request.'
        : command === 'render.summary'
          ? 'Document compiled: main.typ; 1 page(s).'
          : 'Compilation succeeded: main.typ.',
      status: 'completed', mutatesWorkspace: false,
      ...(command === 'render.page' ? { imageDelivery: 'included' } : {}),
      locations: []
    })
    const log = {
      format: 'tylina-agent-session-log',
      version: 1,
      session: {
        model,
        usage: { attempts: 8, total: 50_000 },
        outcome: { status: 'completed', error: null }
      },
      limits: completeLimits(),
      entries: [{
        kind: 'user', text: testCase.prompt,
        skill: { id: testCase.skillId, target: 'blank' }, attachments: []
      }, ...tools, { kind: 'agent', text: '已完成。' }]
    }
    expect(auditWebLiveAgentSessionLog({
      value: log,
      testCase,
      model,
      finalPageCount: 1,
      forbiddenSecrets: ['private-live-key']
    })).toEqual([])
  })

  test('reports missing resources, private state, secrets, and model substitution', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-chat', modelCatalog: {},
          usage: { attempts: 99, total: 200_000 },
          outcome: { status: 'failed', error: 'failed' }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId }
        }, {
          kind: 'tool', arguments: 'private-live-key', result: '',
          mutatesWorkspace: false,
          canonicalInvocation: canonicalInvocation('tylina', {
            command: 'help', args: {}
          })
        }]
      },
      testCase,
      model: 'deepseek-v4-flash',
      forbiddenSecrets: ['private-live-key']
    })
    expect(issues).toContain('session log records a different model')
    expect(issues).toContain('session log exposes a configured secret')
    expect(issues).toContain(
      'session log exposes private provider field: modelCatalog'
    )
    expect(issues).toContain(
      `session used 99 model attempts; limit is ${testCase.maxModelAttempts}`
    )
    expect(issues.some((issue) =>
      issue.startsWith('missing Skill resource invocation')))
      .toBe(true)
    expect(issues).toContain(
      'missing final render.page after the last workspace mutation'
    )
  })

  test('failed reads and failed edits never count as completed evidence', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash',
          usage: { attempts: 3, total: 10_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId, target: 'blank' }
        }, {
          kind: 'tool', status: 'failed', mutatesWorkspace: true,
          canonicalInvocation: canonicalInvocation('tylina', {
            command: 'skill.read',
            args: { path: testCase.requiredResourcePaths[0] }
          }),
          arguments: [
            'Command: skill.read',
            ...testCase.requiredResourcePaths
          ].join('\n')
        }, {
          kind: 'tool', status: 'completed', mutatesWorkspace: false,
          canonicalInvocation: canonicalInvocation('tylina', {
            command: 'help', args: {}
          }),
          arguments: 'Command: document.validate\nCommand: render.page'
        }]
      },
      testCase,
      model: 'deepseek-v4-flash'
    })
    expect(issues).toContain('session log contains no completed workspace mutation')
    expect(issues.some((issue) =>
      issue.startsWith('missing Skill resource invocation')))
      .toBe(true)
  })

  test('requires exact page counts for fixed-form scenarios', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'quick-slides')!
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 2, total: 10_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId, target: testCase.target }
        }]
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 4
    })
    expect(issues).toContain('final document has 4 pages; expected exactly 5')
  })

  test('requires the final render summary to own the observed page count', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const resources = testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `resource-${index}`, status: 'completed',
      mutatesWorkspace: false,
      arguments: `Read ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    }))
    const tool = (id: string, command: string, result: string, args = {}) => ({
      kind: 'tool', id, status: 'completed', mutatesWorkspace: false,
      arguments: `Run ${command}`,
      canonicalInvocation: canonicalInvocation('tylina', { command, args }),
      result,
      ...(command === 'render.page' ? { imageDelivery: 'included' } : {})
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...resources, {
      kind: 'tool', id: 'write', status: 'completed', mutatesWorkspace: true,
      arguments: 'Write main.typ',
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Score'
      }),
      result: 'Wrote main.typ.'
    },
    tool('validate', 'document.validate', 'Compilation succeeded: main.typ.'),
    tool('summary', 'render.summary', 'Document compiled: main.typ; 2 page(s).'),
    tool('page', 'render.page', [
      'Rendered page 1.',
      'Image delivery: included 1 image in the immediate model request.'
    ].join('\n'), { page: 1, ppi: 144 }),
    { kind: 'agent', id: 'final', text: 'Done.' }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 4, total: 4000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toContain(
      'final render.summary reports 2 pages; rendered document has 1'
    )
  })

  test('allows a known page to render before an optional page summary', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `resource-${index}:call-0`, status: 'completed',
      mutatesWorkspace: false, arguments: `Read ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    })), {
      kind: 'tool', id: 'mutation:call-write', status: 'completed',
      mutatesWorkspace: true, arguments: 'Write main.typ',
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Score'
      }),
      result: 'Wrote main.typ.'
    }, {
      kind: 'tool', id: 'verification:call-validate', status: 'completed',
      mutatesWorkspace: false, arguments: 'Validate document',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'document.validate', args: {}
      }),
      result: 'Compilation succeeded: main.typ.'
    }, {
      kind: 'tool', id: 'visual-batch:call-page', status: 'completed',
      mutatesWorkspace: false, arguments: 'Render page 1',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page: 1, ppi: 144 }
      }),
      result: [
        'Rendered page 1.',
        'Image delivery: included 1 image in the immediate model request.'
      ].join('\n'),
      imageDelivery: 'included'
    }, {
      kind: 'tool', id: 'visual-batch:call-summary', status: 'completed',
      mutatesWorkspace: false, arguments: 'Summarize document',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.summary', args: {}
      }),
      result: 'Document compiled: main.typ; 1 page(s).'
    }, {
      kind: 'agent', id: 'final', text: 'Done.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 4, total: 4000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).not.toContain('final render.page ran before the model received the final render.summary page count')
  })

  test('accepts a read-only citation audit and rejects any workspace mutation', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) =>
      id === 'audit-citations'
    )!
    const tool = (
      id: string,
      name: string,
      input: unknown,
      result: string,
      mutatesWorkspace = false
    ) => ({
      kind: 'tool', id: `${id}:call-0`, status: 'completed',
      mutatesWorkspace,
      arguments: `Completed ${name}`,
      canonicalInvocation: canonicalInvocation(name, input),
      result
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => tool(
      `resource-${index}`,
      'tylina',
      { command: 'skill.read', args: { path } },
      'Read citation workflow.'
    )), tool('read', 'read', { file_path: 'main.typ' }, 'Read main.typ.'),
    {
      kind: 'agent', id: 'final',
      text: 'missing2024 is missing; unused2024 is unused; ' +
        'leeDuplicate duplicates lee2025.'
    }]
    const log = {
      format: 'tylina-agent-session-log', version: 1,
      session: {
        model: 'deepseek-v4-flash', usage: { attempts: 7, total: 10_000 },
        outcome: { status: 'completed', error: null }
      },
      limits: completeLimits(), entries
    }
    expect(auditWebLiveAgentSessionLog({
      value: log,
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })).toEqual([])

    const mutated = {
      ...log,
      entries: [
        ...entries.slice(0, -1),
        tool('edit', 'edit', {
          file_path: 'main.typ', old_string: 'note', new_string: 'changed'
        }, 'Edited main.typ.', true),
        ...entries.slice(-1)
      ]
    }
    expect(auditWebLiveAgentSessionLog({
      value: mutated,
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })).toContain('review-only session mutated the workspace')

    const visuallyOverworked = {
      ...log,
      entries: [
        ...entries.slice(0, -1),
        tool('page', 'tylina', {
          command: 'render.page', args: { page: 1, ppi: 144 }
        }, 'Rendered page 1.\nImage delivery: included 1 image in the model request.'),
        ...entries.slice(-1)
      ]
    }
    expect(auditWebLiveAgentSessionLog({
      value: visuallyOverworked,
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })).toContain('unexpected tool invocation: render.page')

    const incompleteResponse = {
      ...log,
      entries: entries.map((entry) => entry.kind === 'agent'
        ? { ...entry, text: 'missing2024 is missing.' }
        : entry)
    }
    expect(auditWebLiveAgentSessionLog({
      value: incompleteResponse,
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })).toContain('final Agent response is missing required text: unused2024')
  })

  test('requires selected Skill resources before the first workspace mutation', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, {
      kind: 'tool', status: 'completed', mutatesWorkspace: true,
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Score'
      })
    }, ...testCase.requiredResourcePaths.map((path) => ({
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      })
    }))]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 2, total: 10_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toEqual(expect.arrayContaining(
      testCase.requiredResourcePaths.map((path) =>
        `Skill resource was not available before the first workspace mutation: ${path}`
      )
    ))
  })

  test('does not treat same-response Skill reads as mutation guidance', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const response = 'unobserved-resource-response'
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `${response}:call-${index}`, status: 'completed',
      mutatesWorkspace: false,
      arguments: `Read ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    })), {
      kind: 'tool', id: `${response}:call-write`, status: 'completed',
      mutatesWorkspace: true,
      arguments: 'Write main.typ',
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Score'
      }),
      result: 'Wrote main.typ.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 1, total: 1000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash'
    })
    expect(issues).toContain(
      'Skill resource was not available before the first workspace mutation: ' +
      testCase.requiredResourcePaths[0]
    )
  })

  test('rejects template discovery and materialization in the wrong order', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'create-exam')!
    const command = (
      name: string,
      mutatesWorkspace = false
    ) => ({
      kind: 'tool', status: 'completed', mutatesWorkspace,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: name, args: {}
      })
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path) => ({
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      })
    })),
    command('template.inspect'),
    command('template.list'),
    command('template.create', true),
    command('document.setMain', true)]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 3, total: 10_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 2
    })
    expect(issues).toContain(
      'template.inspect ran before the model received the template.list result'
    )
  })

  test('requires each template transition result before the next transition', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'create-exam')!
    const responseId = 'one-unobserved-batch'
    const command = (name: string, index: number, mutatesWorkspace = false) => ({
      kind: 'tool', id: `${responseId}:call-${index}`,
      status: 'completed', mutatesWorkspace,
      arguments: `Run ${name}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: name, args: {}
      }),
      result: `Completed ${name}.`
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `resource-${index}:call-0`, status: 'completed',
      mutatesWorkspace: false, arguments: `Read ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    })),
    command('template.list', 0),
    command('template.inspect', 1),
    command('template.create', 2, true),
    command('document.setMain', 3, true)]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 2, total: 2000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 2
    })
    expect(issues).toEqual(expect.arrayContaining([
      'template.inspect ran before the model received the template.list result',
      'template.create ran before the model received the template.inspect result',
      'document.setMain ran before the model received the template.create result'
    ]))
  })

  test('rejects Skill-root paths sent to workspace file tools', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 2, total: 10_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId, target: testCase.target }
        }, {
          kind: 'tool', status: 'failed', mutatesWorkspace: false,
          canonicalInvocation: canonicalInvocation('read', {
            file_path: '_shared/packages/scoryst/README.md'
          })
        }]
      },
      testCase,
      model: 'deepseek-v4-flash'
    })
    expect(issues).toContain(
      'Skill resource was sent to workspace read: ' +
      '_shared/packages/scoryst/README.md'
    )
  })

  test('rejects a successful-looking run that spins on tools and failures', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const tools = Array.from({ length: testCase.maxToolCalls + 1 }, (_, index) => ({
      kind: 'tool',
      status: index < testCase.maxFailedToolCalls + 1 ? 'failed' : 'completed',
      mutatesWorkspace: index === testCase.maxFailedToolCalls + 1,
      canonicalInvocation: canonicalInvocation(
        index === testCase.maxFailedToolCalls + 1 ? 'edit' : 'tylina',
        index === testCase.maxFailedToolCalls + 1
          ? { file_path: 'main.typ', old_string: '', new_string: '= Test' }
          : { command: 'help', args: {} }
      ),
      arguments: [
        'Command: skill.read',
        ...testCase.requiredResourcePaths,
        ...testCase.requiredCommands
      ].join('\n')
    }))
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash',
          usage: {
            attempts: testCase.maxModelAttempts + 1,
            total: testCase.maxTotalTokens + 1
          },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId, target: 'blank' }
        }, ...tools]
      },
      testCase,
      model: 'deepseek-v4-flash'
    })

    expect(issues).toContain(
      `session used ${tools.length} tool calls; limit is ${testCase.maxToolCalls}`
    )
    expect(issues).toContain(
      `session had ${testCase.maxFailedToolCalls + 1} failed tool calls; ` +
      `limit is ${testCase.maxFailedToolCalls}`
    )
    expect(issues).toContain(
      `session used ${testCase.maxModelAttempts + 1} model attempts; ` +
      `limit is ${testCase.maxModelAttempts}`
    )
    expect(issues).toContain(
      `session used ${testCase.maxTotalTokens + 1} tokens; ` +
      `limit is ${testCase.maxTotalTokens}`
    )
  })

  test('distinguishes readable tool titles from raw protocol JSON', () => {
    expect(isReadableToolCardSummary('Read Skill resource')).toBe(true)
    expect(isReadableToolCardSummary('Validate document · main.typ')).toBe(true)
    expect(isReadableToolCardSummary('{"command":"skill.read"}')).toBe(false)
    expect(isReadableToolCardSummary('[{"file_path":"main.typ"}]')).toBe(false)
  })

  test('uses canonical invocations and requires final checks after the last edit', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const resources = testCase.requiredResourcePaths.map((path) => ({
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      arguments: JSON.stringify({
        command: 'skill.read', args: { path: `${path}-spoofed` }
      }),
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read resource.'
    }))
    const checked = (command: string, result: string, args = {}) => ({
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      arguments: `Readable summary that mentions ${command}`,
      canonicalInvocation: canonicalInvocation('tylina', { command, args }),
      result
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...resources,
    checked('document.validate', 'Compilation succeeded: main.typ.'),
    checked('render.summary', 'Document compiled: main.typ; 1 page(s).'),
    checked('render.page', [
      'Rendered page 1.',
      'Image delivery: included 1 image in the model request.'
    ].join('\n'), { page: 1, ppi: 144 }), {
      kind: 'tool', status: 'completed', mutatesWorkspace: true,
      arguments: 'Edit main.typ',
      canonicalInvocation: canonicalInvocation('edit', {
        file_path: 'main.typ', old_string: '', new_string: '= Changed'
      }),
      result: 'Edited main.typ.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 4, total: 20_000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toEqual(expect.arrayContaining([
      'missing final document.validate after the last workspace mutation',
      'missing final render.summary after the last workspace mutation',
      'missing final render.page after the last workspace mutation',
      'final render.page did not inspect page 1'
    ]))
  })

  test('requires selected resources to reach the model before discovery starts', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) =>
      id === 'ieee-paper-blank'
    )!
    const responseId = 'response-one'
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, {
      kind: 'tool', id: `${responseId}:call-0`, status: 'completed',
      mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path: testCase.requiredResourcePaths[0] }
      }),
      result: 'Templates and package guidance.'
    }, {
      kind: 'tool', id: `${responseId}:call-1`, status: 'completed',
      mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'template.list', args: { query: 'charged-ieee' }
      }),
      result: 'Templates: one matching exact versioned spec.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 1, total: 1000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash'
    })
    expect(issues).toContain(
      'template.list ran before required Skill resources were available to the model: ' +
      testCase.requiredResourcePaths[0]
    )
  })

  test('does not let incorrect mutation metadata preserve stale verification', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `resource-${index}`, status: 'completed',
      mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    })), {
      kind: 'tool', id: 'check', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'document.validate', args: {}
      }),
      result: 'Compilation succeeded: main.typ.'
    }, {
      kind: 'tool', id: 'write', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Changed'
      }),
      result: 'Wrote main.typ.'
    }, {
      kind: 'agent', id: 'final', text: 'Done.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 2, total: 2000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toEqual(expect.arrayContaining([
      'workspace mutation was not marked as mutating: write',
      'missing final document.validate after the last workspace mutation',
      'missing final render.summary after the last workspace mutation',
      'missing final render.page after the last workspace mutation'
    ]))
  })

  test('does not accept verification requested beside an unobserved mutation', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...testCase.requiredResourcePaths.map((path, index) => ({
      kind: 'tool', id: `resources-${index}:call-0`, status: 'completed',
      mutatesWorkspace: false,
      arguments: `Read ${path}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'skill.read', args: { path }
      }),
      result: 'Read selected resource.'
    })), {
      kind: 'tool', id: 'mutation-response:call-0', status: 'completed',
      mutatesWorkspace: true,
      arguments: 'Write main.typ',
      canonicalInvocation: canonicalInvocation('write', {
        file_path: 'main.typ', content: '= Changed'
      }),
      result: 'Wrote main.typ.'
    }, {
      kind: 'tool', id: 'mutation-response:call-1', status: 'completed',
      mutatesWorkspace: false,
      arguments: 'Validate document',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'document.validate', args: {}
      }),
      result: 'Compilation succeeded: main.typ.'
    }, {
      kind: 'tool', id: 'mutation-response:call-2', status: 'completed',
      mutatesWorkspace: false,
      arguments: 'Summarize document',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.summary', args: {}
      }),
      result: 'Document compiled: main.typ; 1 page(s).'
    }, {
      kind: 'tool', id: 'mutation-response:call-3', status: 'completed',
      mutatesWorkspace: false,
      arguments: 'Render page 1',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page: 1, ppi: 144 }
      }),
      result: [
        'Rendered page 1.',
        'Image delivery: included 1 image in the immediate model request.'
      ].join('\n')
    }, {
      kind: 'agent', id: 'final-response', text: 'Done.'
    }]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 3, total: 3000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toEqual(expect.arrayContaining([
      'missing final document.validate after the last workspace mutation',
      'missing final render.summary after the last workspace mutation',
      'missing final render.page after the last workspace mutation'
    ]))
  })

})
