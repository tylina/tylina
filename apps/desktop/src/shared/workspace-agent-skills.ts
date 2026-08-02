export const WORKSPACE_AGENT_SKILL_IDS = [
  'continue-writing',
  'improve-writing',
  'summarize-content',
  'organize-notes',
  'typst-authoring',
  'write-report',
  'write-academic-paper',
  'write-assignment',
  'quick-slides',
  'touying-slides',
  'typst-diagnostics',
  'review-academic',
  'write-math-proof',
  'review-math-proof',
  'write-theorem',
  'build-table',
  'clarify-table',
  'build-chart',
  'build-diagram',
  'write-pseudocode'
] as const

export const WORKSPACE_AGENT_SKILL_RESOURCE_IDS = [
  'typst-authoring',
  'typst-academic',
  'typst-slides-simple',
  'typst-slides-complex',
  'typst-theorems',
  'typst-tables',
  'typst-charts',
  'typst-diagrams',
  'typst-pseudocode'
] as const

export type WorkspaceAgentSkillId =
  (typeof WORKSPACE_AGENT_SKILL_IDS)[number]

export type WorkspaceAgentSkillResourceId =
  (typeof WORKSPACE_AGENT_SKILL_RESOURCE_IDS)[number]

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
  resources: readonly WorkspaceAgentSkillResourceId[]
  task: string
}

const TYPST_CORE_RESOURCE = ['typst-authoring'] as const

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
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Continue writing from the user-selected insertion point.',
      'Match the surrounding document’s purpose, voice, terminology, and Typst structure,',
      'and add only the content needed for the user-visible request.'
    ].join(' ')
  },
  'improve-writing': {
    workflow: 'source',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Improve the selected or current writing for clarity, flow, grammar, and tone.',
      'Preserve the author’s meaning, labels, references, and valid Typst structure,',
      'and avoid broadening the scope beyond what the user asked to revise.'
    ].join(' ')
  },
  'summarize-content': {
    workflow: 'review',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Summarize the target into a concise, accurate account of its main ideas,',
      'important evidence, decisions, and open questions.',
      'Do not invent facts that are not supported by the source material.'
    ].join(' ')
  },
  'organize-notes': {
    workflow: 'source',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Organize the material into concise, navigable notes.',
      'Preserve important facts, make the hierarchy explicit, and use native semantic',
      'Typst structures that remain accessible and easy to edit.'
    ].join(' ')
  },
  'typst-authoring': {
    workflow: 'visual',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Create or refactor a maintainable Typst document for the requested purpose.',
      'Preserve the workspace’s established document model and resources, and keep',
      'content structure, reusable styling, and one-off layout decisions distinguishable.'
    ].join(' ')
  },
  'write-report': {
    workflow: 'visual',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Create or improve a coherent report for the stated purpose and audience.',
      'Use an evidence-aware section structure, distinguish findings from interpretation,',
      'preserve source attribution, and end with conclusions that follow from the material.'
    ].join(' ')
  },
  'write-academic-paper': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-academic'],
    task: [
      'Create or improve an academic paper around the intended contribution and audience.',
      'Keep claims aligned with supplied evidence, preserve labels and references, and',
      'reuse bibliography keys and venue conventions already present in the workspace.',
      'Never invent citations, evidence, or results; mark missing support explicitly.'
    ].join(' ')
  },
  'write-assignment': {
    workflow: 'visual',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Create or improve a course assignment for the stated learner level and objectives.',
      'Preserve required questions, constraints, rubrics, and provided facts; clearly',
      'distinguish the assignment prompt from the answer or instructor notes.',
      'Do not fabricate solutions, grading criteria, sources, or experimental results.'
    ].join(' ')
  },
  'quick-slides': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-slides-simple'],
    task: [
      'Create a usable presentation quickly from the supplied content.',
      'Use one selected bundled theme and learn it only from its theme.md and demo.typ.',
      'Keep planning lightweight while still compiling and visually checking every page.'
    ].join(' ')
  },
  'touying-slides': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-slides-complex'],
    task: [
      'Create or materially improve a polished Typst presentation.',
      'Inspect the existing framework, import versions, theme, aspect ratio, slide idiom,',
      'animation, overflow, and speaker-note conventions before editing.',
      'Use the complete bundled presentation workflow and visually inspect every page.'
    ].join(' ')
  },
  'typst-diagnostics': {
    workflow: 'diagnostic',
    resources: TYPST_CORE_RESOURCE,
    task: [
      'Diagnose the current document with real Typst or Tinymist evidence.',
      'Explain the provider or source boundary that owns each relevant failure and avoid',
      'broad rewrites, guessed syntax, or text-only error interpretation.'
    ].join(' ')
  },
  'review-academic': {
    workflow: 'review',
    resources: ['typst-authoring', 'typst-academic'],
    task: [
      'Review academic writing for claim clarity, evidence, structure, terminology,',
      'citation support, and reader-facing presentation.',
      'Separate factual gaps from stylistic suggestions and preserve the author’s',
      'intended contribution.'
    ].join(' ')
  },
  'write-math-proof': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-theorems'],
    task: [
      'Draft or improve the requested mathematical statement, derivation, theorem,',
      'or proof while preserving the intended claim and established notation.',
      'Make dependencies and proof structure explicit, and typeset the result semantically.'
    ].join(' ')
  },
  'review-math-proof': {
    workflow: 'review',
    resources: ['typst-authoring', 'typst-theorems'],
    task: [
      'Review mathematical statements, derivations, theorems, or proofs for correctness,',
      'missing assumptions, notation consistency, references, and explanatory clarity.',
      'Do not silently change a statement to make its proof work; identify the gap or',
      'counterexample and distinguish mathematical corrections from typesetting changes.'
    ].join(' ')
  },
  'write-theorem': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-theorems'],
    task: [
      'Create or improve semantic theorem, lemma, definition, example, and proof blocks.',
      'Reuse the workspace theorem system when present; otherwise choose a verified native',
      'or package-backed structure without inventing package APIs.'
    ].join(' ')
  },
  'build-table': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-tables'],
    task: [
      'Create a semantic table from the supplied data and the user’s intended comparison.',
      'Choose columns, grouping, headers, alignment, caption, and labels from the actual',
      'data and reading task while preserving every value and its meaning.'
    ].join(' ')
  },
  'clarify-table': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-tables'],
    task: [
      'Clean and clarify a semantic table while preserving its data and meaning.',
      'Preserve headers, units, labels, ordering, source attribution, and every value.',
      'Do not invent missing values or silently reshape, group, or aggregate the data.'
    ].join(' ')
  },
  'build-chart': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-charts'],
    task: [
      'Create or improve a chart that answers the requested comparison or trend question.',
      'Preserve the supplied data and choose a verified Typst recipe that remains legible',
      'at the document’s actual output size.'
    ].join(' ')
  },
  'build-diagram': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-diagrams'],
    task: [
      'Create or improve a diagram whose structure matches the supplied relationships.',
      'Prefer editable semantic source, preserve labels and edge meaning, and use a verified',
      'Mermaid, Fletcher, CeTZ, or native Typst route appropriate to the workspace.'
    ].join(' ')
  },
  'write-pseudocode': {
    workflow: 'visual',
    resources: ['typst-authoring', 'typst-pseudocode'],
    task: [
      'Create or improve readable pseudocode while preserving the algorithm’s semantics.',
      'Keep names, inputs, outputs, invariants, and complexity claims grounded in the',
      'supplied algorithm, and use a compile-verified Typst representation.'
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
    'Build on the existing workspace and preamble rather than replacing unrelated resources.',
    'For a creation task, use tylina_list_templates before claiming a template choice.'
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

export function getWorkspaceAgentSkillResourceIds(
  id: WorkspaceAgentSkillId
): readonly WorkspaceAgentSkillResourceId[] {
  return SKILL_DEFINITIONS[id].resources
}

export function createWorkspaceAgentSkillInstruction(
  invocation: WorkspaceAgentSkillInvocation
): string {
  const definition = SKILL_DEFINITIONS[invocation.id]
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    TARGET_GUIDANCE[invocation.target],
    WORKFLOW_GUIDANCE[definition.workflow],
    definition.task,
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
