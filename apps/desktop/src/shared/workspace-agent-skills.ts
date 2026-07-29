export const WORKSPACE_AGENT_SKILL_IDS = [
  'continue-writing',
  'improve-writing',
  'summarize-content',
  'organize-notes',
  'write-report',
  'write-academic-paper',
  'write-assignment',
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

type WorkspaceAgentSkillWorkflow =
  | 'review'
  | 'source'
  | 'visual'
  | 'diagnostic'

interface WorkspaceAgentSkillDefinition {
  workflow: WorkspaceAgentSkillWorkflow
  task: string
}

const TYPST_CORE_GUIDANCE = [
  'Use Tylina’s document-first Typst workflow.',
  'Before acting, inspect the current persisted main file, nearby source, imports,',
  'template or theme, and any bibliography, data, or resources relevant to the target.',
  'Typst source and resources are canonical; keep unrelated source intact and make',
  'reviewable changes through the normal workspace files and History.',
  'Never invent a Typst or package API, and never silently replace or upgrade an import',
  'version. Reuse the exact version and conventions already present in the workspace;',
  'when none exist, verify current official documentation before adding a dependency.'
].join(' ')

const WORKFLOW_GUIDANCE: Record<WorkspaceAgentSkillWorkflow, string> = {
  review: [
    'Ground the review in the attached target and current workspace files.',
    'Do not edit unless the user-visible prompt asks for changes.',
    'If files change, reread the persisted source, keep the smallest reviewable diff,',
    'and call tylina_validate_document before claiming the result is valid.'
  ].join(' '),
  source: [
    'Reread the persisted source immediately before editing and keep the change scoped',
    'to the visible target and request.',
    'After any file change, call tylina_validate_document and resolve relevant structured',
    'diagnostics before claiming success. If the tool is unavailable, state that the',
    'result was not compile-verified.'
  ].join(' '),
  visual: [
    'After any file change, call tylina_validate_document, then use',
    'tylina_render_summary to confirm pagination.',
    'Use tylina_render_overview only to locate suspicious or affected pages and',
    'tylina_render_page at an appropriate PPI to inspect those pages in detail.',
    'Compilation alone is not visual verification: check overflow, clipping, collisions,',
    'missing content, contrast, and unexpected pagination.',
    'If any Tylina tool is unavailable, report exactly which verification remains undone.'
  ].join(' '),
  diagnostic: [
    'Call tylina_validate_document before diagnosing and use its structured diagnostics,',
    'source ranges, severity, and hints instead of parsing an error string.',
    'Trace the owning source or package boundary, explain the root cause, and make only',
    'the smallest requested fix. Validate again after a change; if layout or pagination',
    'changed, also use the rendered summary, overview, and target-page tools.'
  ].join(' ')
}

const SKILL_DEFINITIONS: Record<
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillDefinition
> = {
  'continue-writing': {
    workflow: 'source',
    task: [
      'Continue writing from the user-selected insertion point.',
      'Match the surrounding document’s purpose, voice, terminology, and Typst structure,',
      'and add only the content needed for the user-visible request.'
    ].join(' ')
  },
  'improve-writing': {
    workflow: 'source',
    task: [
      'Improve the selected or current writing for clarity, flow, grammar, and tone.',
      'Preserve the author’s meaning, labels, references, and valid Typst structure,',
      'and avoid broadening the scope beyond what the user asked to revise.'
    ].join(' ')
  },
  'summarize-content': {
    workflow: 'review',
    task: [
      'Summarize the target into a concise, accurate account of its main ideas,',
      'important evidence, decisions, and open questions.',
      'Do not invent facts that are not supported by the source material.'
    ].join(' ')
  },
  'organize-notes': {
    workflow: 'source',
    task: [
      'Organize the material into concise, navigable notes.',
      'Preserve important facts, make the hierarchy explicit, and use native semantic',
      'Typst structures that remain accessible and easy to edit.'
    ].join(' ')
  },
  'write-report': {
    workflow: 'visual',
    task: [
      'Create or improve a coherent report for the stated purpose and audience.',
      'Use an evidence-aware section structure, distinguish findings from interpretation,',
      'preserve source attribution, and end with conclusions that follow from the material.'
    ].join(' ')
  },
  'write-academic-paper': {
    workflow: 'visual',
    task: [
      'Create or improve an academic paper around the intended contribution and audience.',
      'Keep claims aligned with supplied evidence, preserve labels and references, and',
      'reuse bibliography keys and venue conventions already present in the workspace.',
      'Never invent citations, evidence, or results; mark missing support explicitly.'
    ].join(' ')
  },
  'write-assignment': {
    workflow: 'visual',
    task: [
      'Create or improve a course assignment for the stated learner level and objectives.',
      'Preserve required questions, constraints, rubrics, and provided facts; clearly',
      'distinguish the assignment prompt from the answer or instructor notes.',
      'Do not fabricate solutions, grading criteria, sources, or experimental results.'
    ].join(' ')
  },
  'touying-slides': {
    workflow: 'visual',
    task: [
      'Create or improve a Touying presentation.',
      'Inspect the existing Touying import, exact package version, theme, aspect ratio,',
      'slide idiom, reveal behavior, and speaker-note conventions before editing.',
      'Do not transplant APIs from another version. Keep each slide focused, preserve',
      'intentional animation and notes, and visually inspect every affected page.'
    ].join(' ')
  },
  'typst-diagnostics': {
    workflow: 'diagnostic',
    task: [
      'Diagnose the current document with real Typst or Tinymist evidence.',
      'Explain the provider or source boundary that owns each relevant failure and avoid',
      'broad rewrites, guessed syntax, or text-only error interpretation.'
    ].join(' ')
  },
  'review-academic': {
    workflow: 'review',
    task: [
      'Review academic writing for claim clarity, evidence, structure, terminology,',
      'citation support, and reader-facing presentation.',
      'Separate factual gaps from stylistic suggestions and preserve the author’s',
      'intended contribution.'
    ].join(' ')
  },
  'review-math-proof': {
    workflow: 'review',
    task: [
      'Review mathematical statements, derivations, theorems, or proofs for correctness,',
      'missing assumptions, notation consistency, references, and explanatory clarity.',
      'Do not silently change a statement to make its proof work; identify the gap or',
      'counterexample and distinguish mathematical corrections from typesetting changes.'
    ].join(' ')
  },
  'clarify-table': {
    workflow: 'visual',
    task: [
      'Clean and clarify tabular information while preserving its data and meaning.',
      'Use a semantic table for related data rather than a layout grid, preserve headers,',
      'units, labels, ordering, and source attribution, and keep key takeaways readable.',
      'Do not invent missing values or silently reshape the data; explain any requested',
      'transformation that changes rows, columns, grouping, or aggregation.'
    ].join(' ')
  }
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
  const definition = SKILL_DEFINITIONS[invocation.id]
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    TARGET_GUIDANCE[invocation.target],
    TYPST_CORE_GUIDANCE,
    WORKFLOW_GUIDANCE[definition.workflow],
    definition.task,
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
