import type { ContentBlock, SessionUpdate } from '@agentclientprotocol/sdk'
import { describe, expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentCompletionVerifier
} from '../../../src/main/workspace-agent/completion-verifier'

type ToolCallUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: 'tool_call' | 'tool_call_update' }
>

describe('workspace Agent completion verifier', () => {
  test('does not add a verifier turn when no Typst source changed', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => 'end_turn' as const)

    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledOnce()
  })

  test('requires a current Tylina validation receipt after a Typst edit', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async (_content: ContentBlock[]) => {
      if (prompt.mock.calls.length === 1) verifier.observe(typstEditUpdate())
      if (prompt.mock.calls.length === 2) {
        verifier.observe(validationUpdate({ valid: true }))
      }
      return 'end_turn' as const
    })

    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')

    expect(prompt).toHaveBeenCalledTimes(2)
    expect(prompt.mock.calls[1]?.[0]).toEqual([
      expect.objectContaining({
        type: 'text',
        text: expect.stringContaining('document.validate')
      })
    ])
  })

  test('accepts validation performed after the latest Typst edit', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => {
      verifier.observe(typstEditUpdate())
      verifier.observe(validationUpdate({ valid: true }))
      return 'end_turn' as const
    })

    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledOnce()
  })

  test('recognizes direct unified arguments and does not confuse another command with validation', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => {
      if (prompt.mock.calls.length === 1) {
        verifier.observe(typstEditUpdate())
        verifier.observe({ ...validationUpdate({ valid: true, toolCallId: 'wrong-command' }),
          rawInput: { command: 'workspace.info' } })
      } else {
        verifier.observe({ ...validationUpdate({ valid: true }), rawInput: { command: 'document.validate' } })
      }
      return 'end_turn' as const
    })
    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  test('continues after invalid diagnostics until validation succeeds', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => {
      if (prompt.mock.calls.length === 1) {
        verifier.observe(typstEditUpdate())
        verifier.observe(validationUpdate({ valid: false }))
      } else {
        verifier.observe(validationUpdate({
          valid: true,
          toolCallId: 'validate-fixed'
        }))
      }
      return 'end_turn' as const
    })

    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  test('rejects a stale receipt that completed after a later edit', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => {
      if (prompt.mock.calls.length === 1) {
        verifier.observe(validationUpdate({
          valid: true,
          status: 'in_progress',
          rawOutput: undefined
        }))
        verifier.observe(typstEditUpdate())
        verifier.observe({
          ...validationUpdate({ valid: true }),
          rawInput: undefined
        })
      } else {
        verifier.observe(validationUpdate({ valid: true, toolCallId: 'fresh' }))
      }
      return 'end_turn' as const
    })

    await expect(verifier.run(prompt, userPrompt())).resolves.toBe('end_turn')
    expect(prompt).toHaveBeenCalledTimes(2)
  })

  test('fails the completion gate when verifier turns never validate', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier({ maxAttempts: 2 })
    const prompt = vi.fn(async () => {
      if (prompt.mock.calls.length === 1) verifier.observe(typstEditUpdate())
      return 'end_turn' as const
    })

    await expect(verifier.run(prompt, userPrompt())).rejects.toThrow(
      'no current successful document.validate result'
    )
    expect(prompt).toHaveBeenCalledTimes(3)
  })

  test('ignores non-Typst file diffs', async () => {
    const verifier = createWorkspaceAgentCompletionVerifier()
    const prompt = vi.fn(async () => {
      verifier.observe({
        ...typstEditUpdate(),
        content: [{
          type: 'diff',
          path: 'notes.md',
          oldText: 'before',
          newText: 'after'
        }]
      })
      return 'end_turn' as const
    })

    await verifier.run(prompt, userPrompt())
    expect(prompt).toHaveBeenCalledOnce()
  })
})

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
  valid,
  status = 'completed',
  rawOutput = {
    result: { structuredContent: { valid, mainFile: 'main.typ' } },
    error: null
  },
  toolCallId = 'validate-main'
}: {
  valid: boolean
  status?: 'in_progress' | 'completed' | 'failed'
  rawOutput?: unknown
  toolCallId?: string
}): ToolCallUpdate {
  return {
    sessionUpdate: status === 'in_progress' ? 'tool_call' : 'tool_call_update',
    toolCallId,
    title: 'mcp.Tylina.tylina',
    kind: 'execute',
    status,
    rawInput: {
      server: 'Tylina',
      tool: 'tylina',
      arguments: { command: 'document.validate' }
    },
    rawOutput
  }
}
