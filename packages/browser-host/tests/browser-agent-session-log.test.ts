import { describe, expect, test } from 'vitest'

import {
  createBrowserAgentSessionLog,
  MAX_BROWSER_AGENT_SESSION_LOG_BYTES
} from '../src/agent/session-log'
import { createCanonicalToolInvocation } from '../src/agent/tool-invocation'
import type { StoredAgentSession } from '../src/agent/storage'

describe('browser Agent session log', () => {
  test('exports the user-visible journal without provider or connection state', () => {
    const session: StoredAgentSession = {
      version: 1,
      revision: 7,
      id: '6d061cb3-8bd1-4cba-ad9a-7518383940cc',
      rootPath: '/workspace',
      connectionId: '8774ac50-1cac-40d8-ad55-462f98aaacb0',
      title: 'Twinkle / draft',
      model: 'model-name',
      updatedAt: Date.UTC(2026, 8, 17, 8, 30),
      harness: 'pi',
      modelCatalog: {
        baseUrl: 'https://private-provider.example/v1',
        models: ['model-name']
      },
      outcome: { status: 'completed', error: null },
      messages: [{
        role: 'system',
        content: 'SYSTEM PROMPT WITH INTERNAL POLICY AND api-key-secret'
      }, {
        role: 'user',
        content: 'Expanded provider prompt with hidden attachment source'
      }, {
        role: 'assistant',
        content: 'Provider protocol message that is not the durable journal'
      }],
      journal: [{
        kind: 'user',
        id: 'prompt-1',
        text: '弄一个小星星乐谱；user-supplied-sensitive-marker',
        skill: { id: 'engrave-music', target: 'blank' },
        attachments: [{
          kind: 'selection',
          filePath: 'notes.typ',
          startLine: 1,
          endLine: 2,
          source: 'private selected source'
        }]
      }, {
        kind: 'message',
        id: 'thought-1',
        role: 'thought',
        text: 'Read the selected music Skill.'
      }, {
        kind: 'tool',
        id: 'tool-1',
        name: 'Read Skill resource',
        input: '{"command":"skill.read","args":{"path":"typst-music/SKILL.md"}}',
        invocation: createCanonicalToolInvocation('tylina', {
          command: 'skill.read',
          args: { path: 'typst-music/SKILL.md' }
        }),
        output: 'Read typst-music/SKILL.md (4,208 characters).',
        status: 'completed',
        edit: false,
        locations: [{ path: 'main.typ', line: 1 }]
      }, {
        kind: 'message',
        id: 'answer-1',
        role: 'agent',
        text: '已完成。'
      }]
    }

    const log = createBrowserAgentSessionLog(session)
    const exported = JSON.parse(log.text)

    expect(log.filename).toBe('Twinkle - draft-session-log.json')
    expect(exported).toMatchObject({
      format: 'tylina-agent-session-log',
      version: 1,
      session: {
        id: session.id,
        title: session.title,
        workspaceRootPath: '/workspace',
        model: 'model-name',
        outcome: { status: 'completed', error: null }
      },
      entries: [{
        kind: 'user',
        text: '弄一个小星星乐谱；user-supplied-sensitive-marker',
        skill: { id: 'engrave-music', target: 'blank' },
        attachments: [{
          kind: 'selection',
          filePath: 'notes.typ',
          characterCount: 23
        }]
      }, {
        kind: 'thought',
        text: 'Read the selected music Skill.'
      }, {
        kind: 'tool',
        title: 'Read Skill resource',
        arguments: expect.stringContaining('typst-music/SKILL.md'),
        canonicalInvocation: {
          name: 'tylina',
          argumentsJson: '{"args":{"path":"typst-music/SKILL.md"},"command":"skill.read"}',
          truncated: false,
          omissions: []
        },
        result: 'Read typst-music/SKILL.md (4,208 characters).',
        status: 'completed',
        mutatesWorkspace: false
      }, {
        kind: 'agent',
        text: '已完成。'
      }]
    })
    expect(log.text).not.toContain('SYSTEM PROMPT')
    expect(log.text).not.toContain('api-key-secret')
    expect(log.text).not.toContain('private-provider.example')
    expect(log.text).not.toContain(session.connectionId)
    expect(log.text).not.toContain('Expanded provider prompt')
    expect(log.text).not.toContain('Provider protocol message')
    expect(log.text).not.toContain('private selected source')
    expect(log.text).toContain('user-supplied-sensitive-marker')
    expect(exported.session).not.toHaveProperty('revision')
    expect(exported.session).not.toHaveProperty('harness')
  })

  test('bounds verbose thought and tool detail without dropping status', () => {
    const repeated = 'x'.repeat(400_000)
    const session = {
      version: 1,
      revision: 0,
      id: '837276a5-098a-4d84-a27b-e6226c54af3c',
      rootPath: '/workspace',
      connectionId: 'fa8bdab0-6a86-4f63-8e14-af4e42be70a6',
      title: 'Large log',
      model: 'model-name',
      updatedAt: 0,
      outcome: { status: 'failed', error: 'Compilation failed' },
      messages: [],
      journal: [{
        kind: 'message', id: 'thought', role: 'thought', text: repeated
      }, {
        kind: 'tool', id: 'tool', name: 'Inspect', input: repeated,
        output: repeated, status: 'failed', edit: false
      }]
    } satisfies StoredAgentSession

    const exported = JSON.parse(createBrowserAgentSessionLog(session).text)

    expect(exported.entries[0].text.length).toBeLessThan(repeated.length)
    expect(exported.entries[0].truncated).toEqual([{
      field: 'text',
      omittedCharacters: repeated.length - 256 * 1024
    }])
    expect(exported.entries[1].arguments.length).toBeLessThan(repeated.length)
    expect(exported.entries[1].result.length).toBeLessThan(repeated.length)
    expect(exported.entries[1].status).toBe('failed')
    expect(exported.entries[1].result).toContain('[truncated')
    expect(exported.limits.truncatedFields).toBe(3)
  })

  test('exports reproducible edit and write inputs while omitting image bytes explicitly', () => {
    const edit = createCanonicalToolInvocation('edit', {
      new_string: '#text(fill: red)[new]',
      old_string: '#text(fill: blue)[old]',
      file_path: 'main.typ',
      replace_all: false,
      allow_compile_errors: false
    })
    const image = createCanonicalToolInvocation('inspect-image', {
      image: { type: 'image', mimeType: 'image/png', data: 'private-image-bytes' },
      url: 'data:image/png;base64,private-data-url-bytes',
      sourceUrl: 'https://images.example/figure.png'
    })
    const session = {
      version: 1,
      revision: 0,
      id: '837276a5-098a-4d84-a27b-e6226c54af3c',
      rootPath: '/workspace',
      connectionId: 'fa8bdab0-6a86-4f63-8e14-af4e42be70a6',
      title: 'Canonical calls',
      model: 'model-name',
      updatedAt: 0,
      outcome: { status: 'completed', error: null },
      messages: [],
      journal: [{
        kind: 'tool', id: 'edit', name: 'Edit file', input: 'Edit main.typ',
        invocation: edit, output: 'Edited main.typ.', status: 'completed', edit: true
      }, {
        kind: 'tool', id: 'image', name: 'Inspect image',
        input: 'data:image/png;base64,private-readable-summary-bytes',
        invocation: image,
        output: 'Inspected image. data:image/png;base64,private-result-bytes',
        imageDelivery: 'included', status: 'completed', edit: false
      }]
    } satisfies StoredAgentSession

    const exported = JSON.parse(createBrowserAgentSessionLog(session).text)
    const editArguments = JSON.parse(exported.entries[0].canonicalInvocation.argumentsJson)

    expect(editArguments).toEqual({
      allow_compile_errors: false,
      file_path: 'main.typ',
      new_string: '#text(fill: red)[new]',
      old_string: '#text(fill: blue)[old]',
      replace_all: false
    })
    expect(exported.entries[0].canonicalInvocation.truncated).toBe(false)
    expect(exported.entries[1].canonicalInvocation).toMatchObject({
      truncated: true,
      omissions: expect.arrayContaining([
        expect.objectContaining({ path: '$.image.data', reason: 'image-bytes' }),
        expect.objectContaining({ path: '$.url', reason: 'image-bytes' })
      ])
    })
    expect(JSON.parse(exported.entries[1].canonicalInvocation.argumentsJson))
      .toHaveProperty('sourceUrl', 'https://images.example/figure.png')
    expect(exported.entries[1].imageDelivery).toBe('included')
    expect(logText(exported)).not.toContain('private-image-bytes')
    expect(logText(exported)).not.toContain('private-data-url-bytes')
    expect(logText(exported)).not.toContain('private-readable-summary-bytes')
    expect(logText(exported)).not.toContain('private-result-bytes')
  })

  test('enforces one total export budget and records omitted entries', () => {
    const session = {
      version: 1,
      revision: 0,
      id: '837276a5-098a-4d84-a27b-e6226c54af3c',
      rootPath: '/workspace',
      connectionId: 'fa8bdab0-6a86-4f63-8e14-af4e42be70a6',
      title: 'Bounded export',
      model: 'model-name',
      updatedAt: 0,
      outcome: { status: 'completed', error: null },
      messages: [],
      journal: Array.from({ length: 64 }, (_, index) => ({
        kind: 'message' as const,
        id: `message-${index}`,
        role: 'agent' as const,
        text: `${index}:`.padEnd(256 * 1024, 'x')
      }))
    } satisfies StoredAgentSession

    const log = createBrowserAgentSessionLog(session)
    const exported = JSON.parse(log.text)

    expect(new TextEncoder().encode(log.text).byteLength)
      .toBeLessThanOrEqual(MAX_BROWSER_AGENT_SESSION_LOG_BYTES)
    expect(exported.entries.length).toBeLessThan(session.journal.length)
    expect(exported.limits).toMatchObject({
      byteBudget: MAX_BROWSER_AGENT_SESSION_LOG_BYTES,
      truncated: true,
      omittedEntries: session.journal.length - exported.entries.length
    })
  })
})

function logText(value: unknown): string {
  return JSON.stringify(value)
}
