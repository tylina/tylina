import bundledSkillsCatalog from '../../resources/skills/catalog.json'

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
  ...WORKSPACE_AGENT_SKILL_IDS,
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

interface BuiltInSkillCatalogEntry {
  id: string
  dependencies: string[]
}

const CATALOG_SKILLS = new Map(
  (bundledSkillsCatalog.skills as BuiltInSkillCatalogEntry[])
    .map((skill) => [skill.id, skill] as const)
)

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
  const skill = CATALOG_SKILLS.get(id)
  if (!skill) throw new Error(`Built-in Skill is missing from catalog: ${id}`)
  return [id, ...skill.dependencies] as WorkspaceAgentSkillResourceId[]
}

export function createWorkspaceAgentSkillInstruction(
  invocation: WorkspaceAgentSkillInvocation
): string {
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    TARGET_GUIDANCE[invocation.target],
    [
      'Follow the selected bundled Skill package and its catalog dependencies.',
      'Their packaged instructions own task semantics and verification requirements.'
    ].join(' '),
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
