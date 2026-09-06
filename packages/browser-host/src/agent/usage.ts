import { z } from 'zod'
import type { WorkspaceAgentRequestUsage, WorkspaceAgentTokenUsage } from '@tylina/editor-host/workspace-agent'

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
export const browserAgentUsageSchema = z.object({
  attempts: count, reported: count, complete: z.boolean(),
  input: count, output: count, total: count,
  last: z.object({ model: z.string().min(1).max(256), input: count, output: count, total: count }).nullable()
}).refine((value) => value.reported <= value.attempts && (value.reported === 0) === (value.last === null))
export type BrowserAgentUsage = z.infer<typeof browserAgentUsageSchema>

export function createBrowserAgentUsage(complete: boolean): BrowserAgentUsage {
  return { attempts: 0, reported: 0, complete, input: 0, output: 0, total: 0, last: null }
}

/** Count one settled attempt. Missing or interrupted responses never fabricate token counts. */
export function recordBrowserAgentUsage(previous: BrowserAgentUsage, model: string, usage: WorkspaceAgentTokenUsage | null): BrowserAgentUsage {
  return browserAgentUsageSchema.parse({
    attempts: previous.attempts + 1, reported: previous.reported + (usage ? 1 : 0), complete: previous.complete && usage !== null,
    input: previous.input + (usage?.input ?? 0), output: previous.output + (usage?.output ?? 0), total: previous.total + (usage?.total ?? 0),
    last: usage ? { model, ...usage } : previous.last
  })
}

export function projectBrowserAgentUsage(usage: BrowserAgentUsage): WorkspaceAgentRequestUsage | null {
  if (!usage.last) return null
  const { last, ...session } = usage
  return { kind: 'requests', last: { ...last }, session, cost: null }
}
