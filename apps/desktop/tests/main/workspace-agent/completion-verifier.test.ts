import type { ContentBlock, SessionUpdate } from '@agentclientprotocol/sdk'
import { TYLINA_MCP_SOURCE_REVISION_META_KEY } from '@tylina/agent-tools/ports'
import { describe, expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentCompletionVerifier
} from '../../../src/main/workspace-agent/completion-verifier'

type ToolCallUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: 'tool_call' | 'tool_call_update' }
>

describe('workspace Agent completion verifier', () => {
  test('does not add a verifier turn when canonical source did not change', async () => {
    const fixture = setup()
    const prompt = vi.fn(async () => 'end_turn' as const)
    await expect(fixture.verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledOnce()
  })

  test('requires validation bound to the current canonical revision', async () => {
    const fixture = setup()
    const prompt = vi.fn(async (_content: ContentBlock[]) => {
      if (prompt.mock.calls.length === 1) {
        fixture.revision = 2
        fixture.verifier.observe(validationUpdate({ revision: 1 }))
      } else {
        fixture.verifier.observe(validationUpdate({ revision: 2, toolCallId: 'fresh' }))
      }
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
    expect(prompt.mock.calls[1]?.[0]).toEqual([
      expect.objectContaining({ text: expect.stringContaining('document.validate') })
    ])
  })

  test('a user edit after a valid receipt makes that receipt stale', async () => {
    const fixture = setup()
    const prompt = vi.fn(async (_content: ContentBlock[]) => {
      if (prompt.mock.calls.length === 1) {
        fixture.revision = 2
        fixture.verifier.observe(validationUpdate({ revision: 2 }))
        fixture.revision = 3
      } else {
        fixture.verifier.observe(validationUpdate({ revision: 3, toolCallId: 'latest' }))
      }
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  test('requires current summary and an image-bearing page for local visual work', async () => {
    const fixture = setup()
    const prompt = vi.fn(async () => {
      if (prompt.mock.calls.length === 1) {
        fixture.revision = 2
        fixture.verifier.observe(validationUpdate({ revision: 2 }))
      } else if (prompt.mock.calls.length === 2) {
        fixture.verifier.observe(summaryUpdate(2, 3))
        fixture.verifier.observe(pageUpdate({ revision: 2, page: 2, image: false }))
      } else {
        fixture.verifier.observe(pageUpdate({
          revision: 2,
          page: 2,
          image: true,
          toolCallId: 'page-image'
        }))
      }
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt(), {
      visualEvidence: true
    })).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(3)
  })

  test('global visual work requires every page reported by the current summary', async () => {
    const fixture = setup()
    const prompt = vi.fn(async (_content: ContentBlock[]) => {
      if (prompt.mock.calls.length === 1) {
        fixture.verifier.observe(pageUpdate({ revision: 1, page: 2, image: true }))
        fixture.revision = 2
        fixture.verifier.observe(validationUpdate({ revision: 2 }))
        fixture.verifier.observe(summaryUpdate(2, 3))
        fixture.verifier.observe(pageUpdate({ revision: 2, page: 1, image: true }))
        fixture.verifier.observe(pageUpdate({
          revision: 2,
          page: 3,
          image: true,
          toolCallId: 'page-3'
        }))
      } else {
        fixture.verifier.observe(pageUpdate({
          revision: 2,
          page: 2,
          image: true,
          toolCallId: 'page-2'
        }))
      }
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt(), {
      visualEvidence: true,
      allPages: true
    })).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
    expect(prompt.mock.calls[1]?.[0]).toEqual([
      expect.objectContaining({
        text: expect.stringContaining('render.page page 2 with image content')
      })
    ])
  })

  test('local visual work does not force unaffected pages onto the new revision', async () => {
    const fixture = setup()
    const prompt = vi.fn(async () => {
      fixture.verifier.observe(summaryUpdate(1, 3))
      fixture.verifier.observe(pageUpdate({ revision: 1, page: 1, image: true }))
      fixture.verifier.observe(pageUpdate({
        revision: 1,
        page: 2,
        image: true,
        toolCallId: 'old-page-2'
      }))
      fixture.verifier.observe(pageUpdate({
        revision: 1,
        page: 3,
        image: true,
        toolCallId: 'old-page-3'
      }))
      fixture.revision = 2
      fixture.verifier.observe(validationUpdate({ revision: 2 }))
      fixture.verifier.observe(summaryUpdate(2, 3))
      fixture.verifier.observe(pageUpdate({
        revision: 2,
        page: 2,
        image: true,
        toolCallId: 'current-page-2'
      }))
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt(), {
      visualEvidence: true
    })).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledOnce()
  })

  test('rejects successful-looking receipts without canonical revision metadata', async () => {
    const fixture = setup({ maxAttempts: 0 })
    const prompt = vi.fn(async () => {
      fixture.revision = 2
      fixture.verifier.observe(validationUpdate({ revision: null }))
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).rejects.toThrow(
      'no current successful document.validate result'
    )
  })

  test('does not treat ACP edit kind or diff locations as canonical mutation truth', async () => {
    const fixture = setup()
    const prompt = vi.fn(async () => {
      fixture.verifier.observe(typstEditUpdate())
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledOnce()
  })

  test('continues after invalid diagnostics until current validation succeeds', async () => {
    const fixture = setup()
    const prompt = vi.fn(async () => {
      fixture.revision = 2
      if (prompt.mock.calls.length === 1) {
        fixture.verifier.observe(validationUpdate({ revision: 2, valid: false }))
      } else {
        fixture.verifier.observe(validationUpdate({
          revision: 2,
          toolCallId: 'validate-fixed'
        }))
      }
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  test('fails after bounded verifier turns without current evidence', async () => {
    const fixture = setup({ maxAttempts: 2 })
    const prompt = vi.fn(async () => {
      fixture.revision = 2
      return 'end_turn' as const
    })
    await expect(fixture.verifier.run(prompt, userPrompt())).rejects.toThrow(
      'no current successful document.validate result'
    )
    expect(prompt).toHaveBeenCalledTimes(3)
  })
})

function setup(options: { maxAttempts?: number } = {}) {
  const fixture = { revision: 1, verifier: undefined as unknown as ReturnType<
    typeof createWorkspaceAgentCompletionVerifier
  > }
  fixture.verifier = createWorkspaceAgentCompletionVerifier({
    ...options,
    readSourceRevision: async () => fixture.revision
  })
  return fixture
}

function userPrompt(): ContentBlock[] {
  return [{ type: 'text', text: 'Update the document.' }]
}

function typstEditUpdate(): ToolCallUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: 'edit-main',
    title: 'Editing files',
    kind: 'edit',
    status: 'completed',
    content: [{
      type: 'diff',
      path: 'main.typ',
      oldText: '= Before\n',
      newText: '= After\n'
    }]
  }
}

function validationUpdate({
  revision,
  valid = true,
  toolCallId = 'validate-main'
}: {
  revision: number | null
  valid?: boolean
  toolCallId?: string
}): ToolCallUpdate {
  return receiptUpdate({
    command: 'document.validate',
    toolCallId,
    revision,
    structuredContent: { valid, mainFile: 'main.typ' },
    failed: !valid
  })
}

function summaryUpdate(revision: number, pageCount: number): ToolCallUpdate {
  return receiptUpdate({
    command: 'render.summary',
    toolCallId: 'summary-main',
    revision,
    structuredContent: { valid: true, mainFile: 'main.typ', pageCount }
  })
}

function pageUpdate({
  revision,
  page,
  image,
  toolCallId = 'page-main'
}: {
  revision: number
  page: number
  image: boolean
  toolCallId?: string
}): ToolCallUpdate {
  return receiptUpdate({
    command: 'render.page',
    toolCallId,
    revision,
    structuredContent: { valid: true, mainFile: 'main.typ', page },
    content: image
      ? [{ type: 'image', mimeType: 'image/png', data: 'page-image-bytes' }]
      : [{ type: 'text', text: 'No image delivered.' }]
  })
}

function receiptUpdate({
  command,
  toolCallId,
  revision,
  structuredContent,
  content = [],
  failed = false
}: {
  command: string
  toolCallId: string
  revision: number | null
  structuredContent: Record<string, unknown>
  content?: Array<Record<string, unknown>>
  failed?: boolean
}): ToolCallUpdate {
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    title: 'mcp.Tylina.tylina',
    kind: 'execute',
    status: failed ? 'failed' : 'completed',
    rawInput: {
      server: 'Tylina',
      tool: 'tylina',
      arguments: { command }
    },
    rawOutput: {
      result: {
        structuredContent,
        content,
        ...(revision === null
          ? {}
          : { _meta: { [TYLINA_MCP_SOURCE_REVISION_META_KEY]: revision } }),
        ...(failed ? { isError: true } : {})
      },
      error: null
    }
  }
}
