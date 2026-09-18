import { z } from 'zod'
import { summarizeWorkspaceAgentAttachment } from '@tylina/agent-tools/prompt'
import { renderToolInvocation } from '@tylina/agent-tools/result-text'
import { normalizeWorkspaceAgentPromptAttachments, type WorkspaceAgentEvent } from '@tylina/editor-host/workspace-agent'
import { normalizeWorkspaceAgentSkillInvocation } from '@tylina/editor-host/workspace-agent-skills'
import { canonicalToolInvocationSchema } from './tool-invocation'

const text = z.string().max(4 * 1024 * 1024), id = z.string().min(1).max(512)
export const journalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('user'), id, text, skill: z.unknown().transform((value, context) => {
    const skill = value === null ? null : normalizeWorkspaceAgentSkillInvocation(value)
    if (value !== null && !skill) context.addIssue({ code: 'custom', message: 'Invalid saved Skill' })
    return skill
  }), attachments: z.unknown().transform((value, context) => {
    const attachments = normalizeWorkspaceAgentPromptAttachments(value)
    if (!attachments) context.addIssue({ code: 'custom', message: 'Invalid saved attachments' })
    return attachments ?? []
  }) }),
  z.object({ kind: z.literal('message'), id, role: z.enum(['agent', 'thought']), text }),
  z.object({ kind: z.literal('tool'), id, name: z.string().max(256), input: text,
    invocation: canonicalToolInvocationSchema.optional(), output: text.optional(),
    imageDelivery: z.enum(['included', 'withheld', 'unknown']).optional(),
    status: z.enum(['in_progress', 'completed', 'failed']), edit: z.boolean(),
    locations: z.array(z.object({ path: z.string().min(1).max(8192), line: z.number().int().min(0).nullable() })).max(64).optional() })
])
export type JournalEntry = z.infer<typeof journalSchema>

export function journalEvent(entry: JournalEntry, sessionId: string, sequence: number): WorkspaceAgentEvent {
  const base = { sessionId, sequence }
  switch (entry.kind) {
    case 'user': return { ...base, type: 'user-message', text: entry.text, skill: entry.skill,
      attachments: entry.attachments.map(summarizeWorkspaceAgentAttachment) }
    case 'message': return { ...base, type: 'message-chunk', role: entry.role, messageId: entry.id, text: entry.text }
    case 'tool': return { ...base, type: 'tool-call', toolCallId: entry.id, title: entry.name,
      kind: entry.edit ? 'edit' : 'read', status: entry.status, locations: entry.locations ?? null,
      details: { input: renderJournalToolInput(entry), output: entry.output ?? null } }
  }
}

export function renderJournalToolInput(
  entry: Extract<JournalEntry, { kind: 'tool' }>
): string {
  if (!entry.invocation) return entry.input
  try {
    return renderToolInvocation(
      entry.invocation.name,
      JSON.parse(entry.invocation.argumentsJson) as unknown
    )
  } catch {
    return entry.input
  }
}

export function appendJournal(journal: JournalEntry[], entry: JournalEntry) {
  const previous = journal.at(-1)
  if (entry.kind === 'message' && previous?.kind === 'message' && previous.id === entry.id) previous.text += entry.text
  else if (entry.kind === 'tool') {
    const index = journal.findIndex((value) => value.kind === 'tool' && value.id === entry.id)
    if (index >= 0) journal[index] = entry
    else journal.push(entry)
  } else journal.push(entry)
}
