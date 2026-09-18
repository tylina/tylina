import { describe, expect, test } from 'vitest'

import {
  auditWebLiveAgentSessionLog,
  countWebLiveAgentImageDeliveries,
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

describe('Web live Agent trajectory quality gates', () => {
  test('rejects document.eval as page-count evidence', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 1, total: 1000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(),
        entries: [{
          kind: 'user', text: testCase.prompt,
          skill: { id: testCase.skillId, target: testCase.target }
        }, {
          kind: 'tool', status: 'completed', mutatesWorkspace: false,
          arguments: 'Evaluate document page count',
          canonicalInvocation: canonicalInvocation('tylina', {
            command: 'document.eval', args: { expression: 'counter(page).final()' }
          }),
          result: 'Evaluation completed.'
        }]
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues).toContain('unexpected tool invocation: document.eval')
  })

  test('rejects repeated canonical failures even when another call separates them', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, {
      kind: 'tool', status: 'failed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'template.inspect', args: { spec: 'same-invalid-value' }
      }),
      result: 'Template unavailable.'
    }, {
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'workspace.info', args: {}
      }),
      arguments: 'Inspect workspace',
      result: 'Workspace main: main.typ.'
    }, {
      kind: 'tool', status: 'failed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'template.inspect', args: { spec: 'same-invalid-value' }
      }),
      result: 'Template unavailable.'
    }, {
      kind: 'tool', status: 'completed', mutatesWorkspace: false,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'workspace.info', args: {}
      }),
      arguments: '{"command":"workspace.info","args":{}}',
      result: '{"command":"workspace.info","result":{"main":"main.typ"}}'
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
      model: 'deepseek-v4-flash'
    })
    expect(issues).toContain(
      'session repeatedly failed the same canonical tool call: template.inspect'
    )
    expect(issues).toContain('tool entry 5 has no readable semantic arguments')
    expect(issues).toContain('tool entry 5 has no readable semantic result')
  })

  test('does not conflate failed calls that use different canonical arguments', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    }, ...['first-invalid-value', 'second-invalid-value'].map((spec) => ({
      kind: 'tool', status: 'failed', mutatesWorkspace: false,
      arguments: `Inspect ${spec}`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'template.inspect', args: { spec }
      }),
      result: 'Template unavailable.'
    }))]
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
      model: 'deepseek-v4-flash'
    })
    expect(issues).not.toContain(
      'session repeatedly failed the same canonical tool call: template.inspect'
    )
  })

  test('counts completed image delivery receipts, including multi-image results', () => {
    expect(countWebLiveAgentImageDeliveries({ entries: [{
      kind: 'tool', id: 'response:call-page-1', status: 'completed',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page: 1 }
      }),
      result: 'Image delivery: included 1 image in the immediate model request.',
      imageDelivery: 'included'
    }, {
      kind: 'tool', id: 'response:call-page-failed', status: 'failed',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page: 2 }
      }),
      result: 'Image delivery: included 1 image in the immediate model request.',
      imageDelivery: 'included'
    }, {
      kind: 'tool', id: 'response:call-page-2', status: 'completed',
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page: 2 }
      }),
      result: 'Image delivery: included 1 image in the immediate model request.',
      imageDelivery: 'included'
    }] })).toBe(2)
  })

  test('rejects redundant page renders but permits a new PPI or document revision', () => {
    const testCase = WEB_LIVE_AGENT_CASES[0]!
    const render = (id: string, page: number, ppi: number) => ({
      kind: 'tool', id, status: 'completed', mutatesWorkspace: false,
      arguments: `Render page ${page} at ${ppi} PPI`,
      canonicalInvocation: canonicalInvocation('tylina', {
        command: 'render.page', args: { page, ppi }
      }),
      result: [
        `Rendered page ${page}.`,
        'Image delivery: included 1 image in the immediate model request.'
      ].join('\n'),
      imageDelivery: 'included'
    })
    const entries = [{
      kind: 'user', text: testCase.prompt,
      skill: { id: testCase.skillId, target: testCase.target }
    },
    render('response-a:page-one', 1, 144),
    render('response-b:page-one-again', 1, 144),
    render('response-c:page-one-detail', 1, 200), {
      kind: 'tool', id: 'response-d:edit', status: 'completed',
      mutatesWorkspace: true, arguments: 'Edit main.typ',
      canonicalInvocation: canonicalInvocation('edit', {
        file_path: 'main.typ', old_string: 'a', new_string: 'b'
      }),
      result: 'Edited main.typ.'
    },
    render('response-e:page-one-after-edit', 1, 144)]
    const issues = auditWebLiveAgentSessionLog({
      value: {
        format: 'tylina-agent-session-log', version: 1,
        session: {
          model: 'deepseek-v4-flash', usage: { attempts: 5, total: 5000 },
          outcome: { status: 'completed', error: null }
        },
        limits: completeLimits(), entries
      },
      testCase,
      model: 'deepseek-v4-flash',
      finalPageCount: 1
    })
    expect(issues.filter((issue) =>
      issue.includes('session repeated render.page')
    )).toEqual([
      'session repeated render.page for page 1 at 144 PPI ' +
      'without a workspace mutation'
    ])
  })
})
