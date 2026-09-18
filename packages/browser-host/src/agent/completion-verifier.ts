import { TYLINA_COMMANDS } from '@tylina/agent-tools/commands'
import { TYLINA_MCP_SOURCE_REVISION_META_KEY } from '@tylina/agent-tools/ports'
import type { ToolResult } from '@tylina/agent-tools/registry'

export type AgentCompletionCommand =
  | 'document.validate'
  | 'render.summary'
  | 'render.page'

export interface AgentCompletionVerifier {
  observeTool(
    name: string,
    input: unknown,
    status: 'running' | 'completed' | 'failed',
    evidence?: { imageDelivered?: boolean; result?: ToolResult }
  ): void
  instruction(): string | null
}

const directCommands = new Map(
  Object.entries(TYLINA_COMMANDS).map(([command, name]) => [name, command])
)

/** Tracks source-bound evidence for one turn without exposing canonical revisions to the Agent. */
export function createAgentCompletionVerifier(options: {
  requireVisualEvidence: boolean
  visualEvidenceAvailable: boolean
  requireAllPages?: boolean
  sourceRevision(): number | null
}): AgentCompletionVerifier {
  const initialRevision = options.sourceRevision()
  let visualEvidenceRequired = options.requireVisualEvidence &&
    options.visualEvidenceAvailable
  const validatedRevisions = new Set<number>()
  const summarizedPageCounts = new Map<number, number>()
  const renderedPages = new Map<number, Set<number>>()

  return {
    observeTool(name, input, status, evidence) {
      const command = completionCommand(name, input)
      if (!command) return
      if (command === 'render.page' && evidence?.imageDelivered === true) {
        visualEvidenceRequired = options.visualEvidenceAvailable
      }
      if (status !== 'completed' ||
        (command === 'render.page' && evidence?.imageDelivered !== true)) return
      const receipt = readCompletionReceipt(evidence?.result)
      if (!receipt) return
      if (command === 'document.validate') {
        validatedRevisions.add(receipt.sourceRevision)
      } else if (command === 'render.summary') {
        const pageCount = readPositiveInteger(receipt.structuredContent.pageCount)
        if (pageCount !== null) {
          summarizedPageCounts.set(receipt.sourceRevision, pageCount)
        }
      } else {
        const page = readPositiveInteger(receipt.structuredContent.page)
        if (page !== null) {
          const pages = renderedPages.get(receipt.sourceRevision) ?? new Set<number>()
          pages.add(page)
          renderedPages.set(receipt.sourceRevision, pages)
        }
      }
    },
    instruction() {
      const sourceRevision = options.sourceRevision()
      if (sourceRevision === null || initialRevision === null ||
        sourceRevision === initialRevision) return null
      const missing = missingReceipts(sourceRevision)
      if (!missing.length) return null
      return [
        'Final verification is incomplete for the current canonical source.',
        'Before finishing, call only these Tylina commands against the current main document:',
        ...missing,
        'If another document change is needed, repeat these checks for the new source.'
      ].join('\n')
    }
  }

  function missingReceipts(sourceRevision: number): string[] {
    const missing: string[] = []
    if (!validatedRevisions.has(sourceRevision)) {
      missing.push(commandLine('document.validate'))
    }
    if (!visualEvidenceRequired) return missing
    const pageCount = summarizedPageCounts.get(sourceRevision)
    if (pageCount === undefined) {
      missing.push(commandLine('render.summary'))
      if (!options.requireAllPages &&
        (renderedPages.get(sourceRevision)?.size ?? 0) === 0) {
        missing.push(commandLine('render.page', 1))
      }
      return missing
    }
    const pages = renderedPages.get(sourceRevision) ?? new Set<number>()
    if (options.requireAllPages) {
      for (let page = 1; page <= pageCount; page += 1) {
        if (!pages.has(page)) missing.push(commandLine('render.page', page))
      }
    } else if (![...pages].some((page) => page <= pageCount)) {
      missing.push(commandLine('render.page', 1))
    }
    return missing
  }
}

function readCompletionReceipt(result: ToolResult | undefined): {
  sourceRevision: number
  structuredContent: Record<string, unknown>
} | null {
  if (!result || result.isError || !isRecord(result.structuredContent)) return null
  if (result.structuredContent.valid !== true) return null
  const sourceRevision = result._meta?.[TYLINA_MCP_SOURCE_REVISION_META_KEY]
  return typeof sourceRevision === 'number' && Number.isSafeInteger(sourceRevision) &&
    sourceRevision >= 0
    ? { sourceRevision, structuredContent: result.structuredContent }
    : null
}

function completionCommand(
  name: string,
  input: unknown
): AgentCompletionCommand | null {
  let command: unknown = directCommands.get(name)
  if (name === 'tylina' && input && typeof input === 'object') {
    command = (input as { command?: unknown }).command
  }
  return command === 'document.validate' ||
    command === 'render.summary' ||
    command === 'render.page'
    ? command
    : null
}

function commandLine(command: AgentCompletionCommand, page?: number): string {
  const args = command === 'render.page'
    ? `,"args":{"page":${page ?? 1}}`
    : ''
  return `- {"command":"${command}"${args}}`
}

function readPositiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
