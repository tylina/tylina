export const WORKSPACE_AGENT_SKILL_IDS = [
  'continue-writing',
  'improve-writing',
  'summarize-content',
  'organize-notes',
  'write-report',
  'touying-slides',
  'typst-diagnostics',
  'review-academic',
  'review-math-proof',
  'clarify-table'
] as const

export type WorkspaceAgentSkillId =
  (typeof WORKSPACE_AGENT_SKILL_IDS)[number]

export type WorkspaceAgentSkillTarget =
  | 'selection'
  | 'insertion'
  | 'document'
  | 'blank'

export interface WorkspaceAgentSkillInvocation {
  id: WorkspaceAgentSkillId
  target: WorkspaceAgentSkillTarget
}

const SKILL_IDS = new Set<string>(WORKSPACE_AGENT_SKILL_IDS)
const SKILL_TARGETS = new Set<string>([
  'selection',
  'insertion',
  'document',
  'blank'
])

const SKILL_TASKS: Record<WorkspaceAgentSkillId, string> = {
  'continue-writing': [
    'Continue writing from the user-selected insertion point.',
    'Match the surrounding document’s purpose, voice, terminology, and Typst structure,',
    'and add only the content needed for the user-visible request.'
  ].join(' '),
  'improve-writing': [
    'Improve the selected or current writing for clarity, flow, grammar, and tone.',
    'Preserve the author’s meaning and valid Typst structure, and avoid broadening',
    'the scope beyond what the user asked to revise.'
  ].join(' '),
  'summarize-content': [
    'Summarize the target into a concise, accurate account of its main ideas,',
    'important evidence, decisions, and open questions.',
    'Do not invent facts that are not supported by the source material.'
  ].join(' '),
  'organize-notes': [
    'Organize the material into concise, navigable notes.',
    'Preserve important facts, make the hierarchy explicit, and use native Typst',
    'structures that remain easy to edit.'
  ].join(' '),
  'write-report': [
    'Create or improve a coherent report with a clear purpose, useful section',
    'structure, evidence-aware prose, and a concise conclusion.'
  ].join(' '),
  'touying-slides': [
    'Create or improve a Touying presentation.',
    'Inspect the workspace for its existing theme, imports, and conventions before',
    'editing; keep slides focused and verify that the result compiles.'
  ].join(' '),
  'typst-diagnostics': [
    'Diagnose the current document with real Typst or Tinymist evidence.',
    'Explain the root cause of relevant errors, make the smallest safe fix when',
    'requested, and verify the resulting document instead of guessing from text.'
  ].join(' '),
  'review-academic': [
    'Review academic writing for claim clarity, evidence, structure, terminology,',
    'and reader-facing presentation; preserve the author’s intended contribution.'
  ].join(' '),
  'review-math-proof': [
    'Review mathematical statements, derivations, theorems, or proofs for correctness,',
    'missing assumptions, notation consistency, and explanatory clarity.'
  ].join(' '),
  'clarify-table': [
    'Clean and clarify tabular information while preserving its meaning.',
    'Improve labels, grouping, alignment, and presentation, and explain any',
    'transformation that changes the data shape.'
  ].join(' ')
}

const TARGET_GUIDANCE: Record<WorkspaceAgentSkillTarget, string> = {
  selection: [
    'The visible target is the source-backed selection attached to this message.',
    'Use it as the primary scope, but inspect the current file before editing because',
    'the captured source may be older than the workspace.'
  ].join(' '),
  insertion: [
    'The visible target is the source-backed insertion point attached to this message.',
    'Use its file, line, column, and bounded source anchors to locate the intended position,',
    'but inspect the current file before editing because the captured context may be older.'
  ].join(' '),
  document: [
    'The visible target is the current document context attached to this message.',
    'Inspect the current workspace files before editing and keep unrelated content intact.'
  ].join(' '),
  blank: [
    'The visible target is the current blank document.',
    'Build on the existing workspace and preamble rather than replacing unrelated resources.'
  ].join(' ')
}

export function normalizeWorkspaceAgentSkillInvocation(
  value: unknown
): WorkspaceAgentSkillInvocation | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentSkillInvocation>
  if (
    typeof candidate.id !== 'string' ||
    !SKILL_IDS.has(candidate.id) ||
    typeof candidate.target !== 'string' ||
    !SKILL_TARGETS.has(candidate.target)
  ) {
    return null
  }
  return {
    id: candidate.id as WorkspaceAgentSkillId,
    target: candidate.target as WorkspaceAgentSkillTarget
  }
}

export function createWorkspaceAgentSkillInstruction(
  invocation: WorkspaceAgentSkillInvocation
): string {
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    TARGET_GUIDANCE[invocation.target],
    SKILL_TASKS[invocation.id],
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
