import type {
  ContentBlock,
  SessionUpdate,
  StopReason
} from '@agentclientprotocol/sdk'
import { TYLINA_MCP_SOURCE_REVISION_META_KEY } from '@tylina/agent-tools/ports'
import {
  getWorkspaceAgentSkillEntrypoint,
  type WorkspaceAgentSkillInvocation
} from '@tylina/editor-host/workspace-agent-skills'

const VALIDATION_COMMAND = 'document.validate'
const SUMMARY_COMMAND = 'render.summary'
const PAGE_COMMAND = 'render.page'
const DEFAULT_MAX_ATTEMPTS = 2

type PromptAgent = (content: ContentBlock[]) => Promise<StopReason>
type ReadSourceRevision = () => Promise<number | null>

export interface WorkspaceAgentCompletionVerifier {
  observe(update: SessionUpdate): void
  run(
    prompt: PromptAgent,
    content: ContentBlock[],
    requirements?: {
      visualEvidence?: boolean
      allPages?: boolean
      initialSourceRevision?: number | null
    }
  ): Promise<StopReason>
}

export class WorkspaceAgentCompletionVerificationError extends Error {
  constructor(missing: string[]) {
    super(
      'Tylina completion verification failed: Typst source changed, but ' +
      `no current successful ${formatMissingReceipts(missing)} result was observed.`
    )
    this.name = 'WorkspaceAgentCompletionVerificationError'
  }
}

export function requiresWorkspaceAgentVisualEvidence(
  skill: WorkspaceAgentSkillInvocation | null,
  imagePromptSupported: boolean
): boolean {
  if (!skill || !imagePromptSupported) return false
  const intent = getWorkspaceAgentSkillEntrypoint(skill.id).intent
  return intent === 'create-or-edit' || intent === 'transform-existing'
}

export function createWorkspaceAgentCompletionVerifier({
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  readSourceRevision = async () => null
}: {
  maxAttempts?: number
  readSourceRevision?: ReadSourceRevision
} = {}): WorkspaceAgentCompletionVerifier {
  let initialRevision: number | null = null
  let requireVisualEvidence = false
  let requireAllPages = false
  const callCommands = new Map<string, string>()
  const validatedRevisions = new Set<number>()
  const summarizedPageCounts = new Map<number, number>()
  const renderedPages = new Map<number, Set<number>>()

  const reset = (requirements: {
    visualEvidence?: boolean
    allPages?: boolean
    initialSourceRevision?: number | null
  }): void => {
    initialRevision = requirements.initialSourceRevision ?? null
    requireVisualEvidence = requirements.visualEvidence === true
    requireAllPages = requirements.allPages === true
    callCommands.clear()
    validatedRevisions.clear()
    summarizedPageCounts.clear()
    renderedPages.clear()
  }

  return {
    observe(update) {
      if (
        update.sessionUpdate !== 'tool_call' &&
        update.sessionUpdate !== 'tool_call_update'
      ) return

      const command = readTylinaCommand(update)
      if (command) callCommands.set(update.toolCallId, command)
      const receiptCommand = command ?? callCommands.get(update.toolCallId)
      if (!isCompletionReceiptCommand(receiptCommand) ||
        update.status !== 'completed') return
      const receipt = readSuccessfulTylinaResult(update.rawOutput)
      if (!receipt) return
      if (receiptCommand === VALIDATION_COMMAND) {
        validatedRevisions.add(receipt.sourceRevision)
      } else if (receiptCommand === SUMMARY_COMMAND) {
        const pageCount = readPositiveInteger(receipt.structuredContent.pageCount)
        if (pageCount !== null) {
          summarizedPageCounts.set(receipt.sourceRevision, pageCount)
        }
      } else if (reportsImageContent(update)) {
        const page = readPositiveInteger(receipt.structuredContent.page)
        if (page !== null) {
          const pages = renderedPages.get(receipt.sourceRevision) ?? new Set<number>()
          pages.add(page)
          renderedPages.set(receipt.sourceRevision, pages)
        }
      }
    },

    async run(prompt, content, requirements = {}) {
      const runRequirements = Object.hasOwn(requirements, 'initialSourceRevision')
        ? requirements
        : {
            ...requirements,
            initialSourceRevision: await readSourceRevision()
          }
      reset(runRequirements)
      let stopReason = await prompt(content)
      if (initialRevision === null) return stopReason
      for (let attempt = 0; stopReason === 'end_turn'; attempt += 1) {
        const sourceRevision = await readSourceRevision()
        if (sourceRevision === null || initialRevision === null ||
          sourceRevision === initialRevision) return stopReason
        const missing = missingReceipts(sourceRevision)
        if (!missing.length) return stopReason
        if (attempt >= maxAttempts) {
          throw new WorkspaceAgentCompletionVerificationError(missing)
        }
        stopReason = await prompt([
          createVerifierPrompt(attempt + 1, missing)
        ])
      }
      return stopReason
    }
  }

  function missingReceipts(sourceRevision: number): string[] {
    const missing: string[] = []
    if (!validatedRevisions.has(sourceRevision)) missing.push(VALIDATION_COMMAND)
    if (!requireVisualEvidence) return missing
    const pageCount = summarizedPageCounts.get(sourceRevision)
    if (pageCount === undefined) {
      missing.push(SUMMARY_COMMAND)
      if (!requireAllPages &&
        (renderedPages.get(sourceRevision)?.size ?? 0) === 0) {
        missing.push(`${PAGE_COMMAND} page 1 with image content`)
      }
      return missing
    }
    const pages = renderedPages.get(sourceRevision) ?? new Set<number>()
    if (requireAllPages) {
      for (let page = 1; page <= pageCount; page += 1) {
        if (!pages.has(page)) {
          missing.push(`${PAGE_COMMAND} page ${page} with image content`)
        }
      }
    } else if (![...pages].some((page) => page <= pageCount)) {
      missing.push(`${PAGE_COMMAND} page 1 with image content`)
    }
    return missing
  }
}

function readTylinaCommand(
  update: Extract<
    SessionUpdate,
    { sessionUpdate: 'tool_call' | 'tool_call_update' }
  >
): string | null {
  const input = asRecord(update.rawInput)
  const arguments_ = asRecord(input?.arguments)
  if (input?.tool === 'tylina' && typeof input.server === 'string' &&
    input.server.toLocaleLowerCase() === 'tylina') {
    return typeof arguments_?.command === 'string'
      ? arguments_.command
      : null
  }
  const displayName = update.name ?? update.title
  return (displayName === 'mcp.Tylina.tylina' || displayName === 'tylina') &&
    typeof input?.command === 'string'
    ? input.command
    : null
}

function isCompletionReceiptCommand(command: string | undefined | null): command is string {
  return command === VALIDATION_COMMAND ||
    command === SUMMARY_COMMAND ||
    command === PAGE_COMMAND
}

function readSuccessfulTylinaResult(rawOutput: unknown): {
  sourceRevision: number
  structuredContent: Record<string, unknown>
} | null {
  const output = asRecord(rawOutput)
  if (!output || output.error != null) return null
  const result = asRecord(output.result) ?? output
  if (!result || result.isError === true) return null
  const structuredContent = asRecord(result.structuredContent)
  if (structuredContent?.valid !== true) return null
  const metadata = asRecord(result._meta)
  const sourceRevision = metadata?.[TYLINA_MCP_SOURCE_REVISION_META_KEY]
  return typeof sourceRevision === 'number' && Number.isSafeInteger(sourceRevision) &&
    sourceRevision >= 0
    ? { sourceRevision, structuredContent }
    : null
}

function reportsImageContent(
  update: Extract<
    SessionUpdate,
    { sessionUpdate: 'tool_call' | 'tool_call_update' }
  >
): boolean {
  if (update.content?.some((item) =>
    item.type === 'content' && isImageContent(item.content)
  )) return true
  const output = asRecord(update.rawOutput)
  const result = asRecord(output?.result) ?? output
  return Array.isArray(result?.content) &&
    result.content.some(isImageContent)
}

function isImageContent(value: unknown): boolean {
  const content = asRecord(value)
  return content?.type === 'image' &&
    typeof content.mimeType === 'string' &&
    content.mimeType.startsWith('image/') &&
    typeof content.data === 'string' &&
    content.data.length > 0
}

function createVerifierPrompt(
  attempt: number,
  missing: string[]
): ContentBlock {
  return {
    type: 'text',
    text: [
      `Tylina completion verifier attempt ${attempt}.`,
      'The current canonical Typst source lacks required completion evidence.',
      `Missing: ${missing.join(', ')}.`,
      'Call `tylina` for only these receipts now. If validation reports invalid,',
      'fix the structured diagnostics first. A render.page receipt counts only when',
      'the completed result contains actual image content. Do not claim completion',
      'until every listed call succeeds for the current source.'
    ].join(' '),
    annotations: { audience: ['assistant'], priority: 1 }
  }
}

function formatMissingReceipts(missing: string[]): string {
  if (missing.length <= 1) return missing[0] ?? 'completion receipt'
  if (missing.length === 2) return `${missing[0]} and ${missing[1]}`
  return `${missing.slice(0, -1).join(', ')}, and ${missing.at(-1)}`
}

function readPositiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}
