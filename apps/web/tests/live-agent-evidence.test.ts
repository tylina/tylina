import { describe, expect, test } from 'vitest'

import {
  auditWebLiveAgentEvidence,
  auditWebLiveAgentWorkspace,
  collectWebLiveAgentTextFiles,
  createWebLiveAgentRunName,
  readWebLiveAgentMetrics,
  summarizeWebLiveAgentWorkspace
} from './live-agent-evidence'
import { WEB_LIVE_AGENT_CASES } from './live-agent-audit'

const workspace = {
  rootPath: '/drafts/evidence',
  rootAccess: 'memory' as const,
  mainFilePath: '/drafts/evidence/paper/main.typ',
  activeSourceFilePath: '/drafts/evidence/paper/main.typ',
  folders: ['/drafts/evidence/paper'],
  files: {
    '/drafts/evidence/paper/main.typ': {
      path: '/drafts/evidence/paper/main.typ', contents: '= Paper\n'
    },
    '/drafts/evidence/template.typ': {
      path: '/drafts/evidence/template.typ', contents: '#let template = it => it\n'
    }
  },
  resources: {
    '/drafts/evidence/logo.png': {
      path: '/drafts/evidence/logo.png', kind: 'image' as const,
      contentsBase64: 'iVBORw=='
    }
  }
}

describe('Web live Agent evidence contract', () => {
  test('uses UTC, model, browser, profile, and run identity in a safe path segment', () => {
    expect(createWebLiveAgentRunName({
      startedAt: '2026-09-17T15:30:12.123Z',
      model: 'deepseek/flash',
      browser: 'chromium',
      profile: 'low cost',
      run: '42'
    })).toBe(
      '2026-09-17T15-30-12-123Z--deepseek-flash--chromium--low-cost--42'
    )
  })

  test('summarizes without content and retains every final text file separately', () => {
    expect(summarizeWebLiveAgentWorkspace(workspace)).toEqual({
      mainFile: 'paper/main.typ',
      activeFile: 'paper/main.typ',
      files: [
        { path: 'paper/main.typ', characters: 8, bytes: 8 },
        { path: 'template.typ', characters: 25, bytes: 25 }
      ],
      folders: ['paper'],
      resources: [{ path: 'logo.png', kind: 'image', bytes: 4 }]
    })
    expect(collectWebLiveAgentTextFiles(workspace)).toEqual([
      { path: 'paper/main.typ', contents: '= Paper\n' },
      { path: 'template.typ', contents: '#let template = it => it\n' }
    ])
    expect(() => collectWebLiveAgentTextFiles({
      ...workspace,
      files: { outside: { path: '/drafts/outside.typ', contents: '' } }
    })).toThrow(/escapes its root/u)
  })

  test('derives bounded metrics and rejects secrets or inline image payloads', () => {
    const log = {
      session: { usage: { attempts: 3, input: 120, output: 20, total: 140 } },
      entries: [
        { kind: 'tool', status: 'completed' },
        { kind: 'tool', status: 'failed' }
      ]
    }
    expect(readWebLiveAgentMetrics(log, 1234.7)).toEqual({
      durationMs: 1235,
      modelAttempts: 3,
      inputTokens: 120,
      outputTokens: 20,
      totalTokens: 140,
      toolCalls: 2,
      failedToolCalls: 1,
      completedToolCalls: 1,
      reasoningCharacters: 0,
      visibleCharacters: 0,
      reasoningCharacterShare: null,
      responseTrace: []
    })
    expect(auditWebLiveAgentEvidence(log, ['secret'])).toEqual([])
    expect(auditWebLiveAgentEvidence({ image: 'data:image/png;base64,AA==' }))
      .toContain('evidence contains inline image bytes')
    expect(auditWebLiveAgentEvidence({ value: 'secret' }, ['secret']))
      .toContain('evidence contains a configured secret')
  })

  test('groups visible text, reasoning, and tool outcomes by model response', () => {
    expect(readWebLiveAgentMetrics({
      session: { usage: { attempts: 2, input: 20, output: 10, total: 30 } },
      entries: [
        { kind: 'thought', id: 'response-a:0', text: 'plan' },
        { kind: 'agent', id: 'response-a:1', text: 'checking' },
        {
          kind: 'tool', id: 'response-a:call-1', status: 'failed',
          mutatesWorkspace: false
        },
        { kind: 'thought', id: 'response-b:0', text: 'fix' },
        {
          kind: 'tool', id: 'response-b:call-2', status: 'completed',
          mutatesWorkspace: true
        }
      ]
    }, 10)).toMatchObject({
      reasoningCharacters: 7,
      visibleCharacters: 8,
      reasoningCharacterShare: 7 / 15,
      responseTrace: [
        {
          index: 1,
          reasoningCharacters: 4,
          visibleCharacters: 8,
          toolCalls: 1,
          failedToolCalls: 1,
          workspaceMutations: 0
        },
        {
          index: 2,
          reasoningCharacters: 3,
          visibleCharacters: 0,
          toolCalls: 1,
          failedToolCalls: 0,
          workspaceMutations: 1
        }
      ]
    })
  })

  test('scopes private field names to session and provider state', () => {
    const documentEvidence = {
      scenario: {
        expectedFields: { messages: 'document copy', apiKey: 'document label' }
      },
      finalFiles: [{
        path: 'main.typ',
        contents: [
          '#let messages = ("hello",)',
          '#let apiKey = "example field, not a credential"'
        ].join('\n')
      }]
    }
    expect(auditWebLiveAgentEvidence(documentEvidence)).toEqual([])
    expect(auditWebLiveAgentEvidence({
      ...documentEvidence,
      sessionLog: { session: { messages: [] } }
    })).toContain('evidence contains private provider state')
    expect(auditWebLiveAgentEvidence({
      ...documentEvidence,
      provider: { apiKey: 'configured elsewhere' }
    })).toContain('evidence contains private provider state')
  })

  test('checks secrets and inline image bytes across final source text', () => {
    expect(auditWebLiveAgentEvidence({
      finalFiles: [{
        path: 'main.typ',
        contents: '#let token = "private-live-key"'
      }]
    }, ['private-live-key'])).toContain('evidence contains a configured secret')
    expect(auditWebLiveAgentEvidence({
      finalFiles: [{
        path: 'main.typ',
        contents: '#raw("data:image/png;base64,AA==")'
      }]
    })).toContain('evidence contains inline image bytes')
  })

  test('rejects residual files and probe folders outside the final artifact', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) =>
      id === 'ieee-paper-blank'
    )!
    const initialWorkspace = {
      mainFile: 'main.typ',
      files: [{ path: 'main.typ' }],
      folders: [],
      resources: []
    }
    const validWorkspace = {
      mainFile: 'paper/main.typ',
      files: [
        { path: 'main.typ' },
        { path: 'paper/main.typ' },
        { path: 'paper/refs.bib' }
      ],
      folders: ['paper'],
      resources: []
    }
    expect(auditWebLiveAgentWorkspace({
      testCase,
      initialWorkspace,
      finalWorkspace: validWorkspace
    })).toEqual([])
    expect(auditWebLiveAgentWorkspace({
      testCase,
      initialWorkspace,
      finalWorkspace: {
        ...validWorkspace,
        files: [...validWorkspace.files, { path: 'probe/check.typ' }],
        folders: ['paper', 'probe']
      }
    })).toEqual(expect.arrayContaining([
      'final workspace has 4 text file(s); expected 3',
      'new text file is outside the final main directory: probe/check.typ',
      'final workspace retains an unrelated folder: probe'
    ]))
  })

  test('requires initial files to remain present during template migration', () => {
    const testCase = WEB_LIVE_AGENT_CASES.find(({ id }) =>
      id === 'ieee-paper-existing'
    )!
    const issues = auditWebLiveAgentWorkspace({
      testCase,
      initialWorkspace: {
        mainFile: 'main.typ', files: [{ path: 'main.typ' }],
        folders: [], resources: []
      },
      finalWorkspace: {
        mainFile: 'paper/main.typ',
        files: [
          { path: 'paper/main.typ' },
          { path: 'paper/refs.bib' }
        ],
        folders: ['paper'], resources: []
      }
    })
    expect(issues).toEqual(expect.arrayContaining([
      'final workspace has 2 text file(s); expected 3',
      'final workspace removed initial text file: main.typ'
    ]))
  })
})
