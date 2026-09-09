import type {
  ContentBlock,
  SessionUpdate,
  StopReason
} from '@agentclientprotocol/sdk'
import { extname } from 'node:path'

const VALIDATION_COMMAND = 'document.validate'
const DEFAULT_MAX_ATTEMPTS = 2

type PromptAgent = (content: ContentBlock[]) => Promise<StopReason>

export interface WorkspaceAgentCompletionVerifier {
  observe(update: SessionUpdate): void
  run(prompt: PromptAgent, content: ContentBlock[]): Promise<StopReason>
}

export class WorkspaceAgentCompletionVerificationError extends Error {
  constructor() {
    super(
      'Tylina completion verification failed: Typst source changed, but ' +
      'no current successful document.validate result was observed.'
    )
    this.name = 'WorkspaceAgentCompletionVerificationError'
  }
}

export function createWorkspaceAgentCompletionVerifier({
  maxAttempts = DEFAULT_MAX_ATTEMPTS
}: {
  maxAttempts?: number
} = {}): WorkspaceAgentCompletionVerifier {
  let sourceRevision = 0
  let validatedRevision = -1
  const sourceMutationCalls = new Set<string>()
  const validationCalls = new Map<string, number>()

  const reset = (): void => {
    sourceRevision = 0
    validatedRevision = -1
    sourceMutationCalls.clear()
    validationCalls.clear()
  }

  return {
    observe(update) {
      if (
        update.sessionUpdate !== 'tool_call' &&
        update.sessionUpdate !== 'tool_call_update'
      ) return

      if (
        !sourceMutationCalls.has(update.toolCallId) &&
        reportsTypstMutation(update)
      ) {
        sourceMutationCalls.add(update.toolCallId)
        sourceRevision += 1
      }

      if (
        !validationCalls.has(update.toolCallId) &&
        reportsTylinaValidation(update)
      ) {
        validationCalls.set(update.toolCallId, sourceRevision)
      }
      const validationRevision = validationCalls.get(update.toolCallId)
      if (
        validationRevision === undefined ||
        update.status !== 'completed' ||
        readValidationResult(update.rawOutput) !== true ||
        validationRevision !== sourceRevision
      ) return
      validatedRevision = validationRevision
    },

    async run(prompt, content) {
      reset()
      let stopReason = await prompt(content)
      for (let attempt = 0; needsVerification(stopReason); attempt += 1) {
        if (attempt >= maxAttempts) {
          throw new WorkspaceAgentCompletionVerificationError()
        }
        stopReason = await prompt([createVerifierPrompt(attempt + 1)])
      }
      return stopReason
    }
  }

  function needsVerification(stopReason: StopReason): boolean {
    return stopReason === 'end_turn' &&
      sourceRevision > 0 &&
      validatedRevision !== sourceRevision
  }
}

function reportsTypstMutation(
  update: Extract<
    SessionUpdate,
    { sessionUpdate: 'tool_call' | 'tool_call_update' }
  >
): boolean {
  if (update.content?.some((item) =>
    item.type === 'diff' && isTypstPath(item.path)
  )) return true
  return (
    update.kind === 'edit' ||
    update.kind === 'delete' ||
    update.kind === 'move'
  ) && update.locations?.some((location) => isTypstPath(location.path)) === true
}

function reportsTylinaValidation(
  update: Extract<
    SessionUpdate,
    { sessionUpdate: 'tool_call' | 'tool_call_update' }
  >
): boolean {
  const input = asRecord(update.rawInput)
  const arguments_ = asRecord(input?.arguments)
  if (input?.tool === 'tylina' && typeof input.server === 'string' &&
    input.server.toLocaleLowerCase() === 'tylina') return arguments_?.command === VALIDATION_COMMAND
  const displayName = update.name ?? update.title
  return (displayName === 'mcp.Tylina.tylina' || displayName === 'tylina') &&
    input?.command === VALIDATION_COMMAND
}

function readValidationResult(rawOutput: unknown): boolean | null {
  const output = asRecord(rawOutput)
  if (!output) return null
  if (output.error != null) return false
  const result = asRecord(output.result)
  if (!result || result.isError === true) return false
  const structuredContent = asRecord(result.structuredContent)
  return typeof structuredContent?.valid === 'boolean'
    ? structuredContent.valid
    : null
}

function createVerifierPrompt(attempt: number): ContentBlock {
  return {
    type: 'text',
    text: [
      `Tylina completion verifier attempt ${attempt}.`,
      'Typst source changed after the latest successful validation receipt.',
      'Call `tylina` with {"command":"document.validate"} now. If it reports invalid, fix the',
      'structured diagnostics and call it again. Do not claim completion until',
      'a completed call reports `valid: true` for the current source.'
    ].join(' '),
    annotations: { audience: ['assistant'], priority: 1 }
  }
}

function isTypstPath(path: string): boolean {
  return extname(path).toLocaleLowerCase() === '.typ'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object'
    ? value as Record<string, unknown>
    : null
}
