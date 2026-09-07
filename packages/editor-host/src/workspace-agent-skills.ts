import bundledSkillsCatalog from '../resources/skills/catalog.json' with { type: 'json' }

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
  'complex-slides',
  'write-cv',
  'create-poster',
  'create-social-cover',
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
  'typst-slides',
  'typst-cv',
  'typst-poster',
  'typst-social-cover',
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

export const WORKSPACE_AGENT_SKILL_INTENTS = [
  'create-or-edit',
  'transform-existing',
  'review',
  'diagnose'
] as const

export type WorkspaceAgentSkillIntent =
  (typeof WORKSPACE_AGENT_SKILL_INTENTS)[number]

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

interface BuiltInSkillCatalogEntrypoint {
  id: string
  skill: string
  mode: string
  intent: WorkspaceAgentSkillIntent
}

const CATALOG_SKILLS = new Map(
  (bundledSkillsCatalog.skills as BuiltInSkillCatalogEntry[])
    .map((skill) => [skill.id, skill] as const)
)

const CATALOG_ENTRYPOINTS = new Map(
  (bundledSkillsCatalog.entrypoints as BuiltInSkillCatalogEntrypoint[])
    .map((entrypoint) => [entrypoint.id, entrypoint] as const)
)

const LEGACY_SKILL_ID_ALIASES = new Map<string, WorkspaceAgentSkillId>([
  ['touying-slides', 'complex-slides']
])

const TARGET_GUIDANCE: Record<WorkspaceAgentSkillTarget, string> = {
  selection: [
    'The visible target is the source-backed selection attached to this message.',
    'Use it as the primary scope, but inspect the current file before editing because',
    'the captured source may be older than the workspace.',
    'A selection does not authorize replacing the surrounding document.'
  ].join(' '),
  insertion: [
    'The visible target is the source-backed insertion point attached to this message.',
    'Use its file, line, column, and bounded source anchors to locate the intended position,',
    'but inspect the current file before editing because the captured context may be older.',
    'Insert at that position unless the user explicitly requests a wider rewrite.'
  ].join(' '),
  document: [
    'The visible target is the current document context attached to this message.',
    'Inspect the current workspace files before editing and keep unrelated content intact.',
    'Document scope does not authorize whole-file replacement.'
  ].join(' '),
  blank: [
    'The current main document is blank, but that does not prove that the workspace is empty',
    'or that no template scaffold was already selected.',
    'Run the shared typst-authoring workspace intent gate before choosing a creation workflow.'
  ].join(' ')
}

const INTENT_GUIDANCE: Record<WorkspaceAgentSkillIntent, string> = {
  'create-or-edit': [
    'This mode may create content when the brief is sufficient or edit the current target.',
    'Preserve existing authored content by default; replacing a populated document requires',
    'explicit user intent. For a distinct new artifact, prefer a new file, select it through',
    '`tylina_set_main_file`, validate the new current main, and keep the previous document.'
  ].join(' '),
  'transform-existing': [
    'This mode requires existing target content or source material supplied by the user.',
    'If neither exists, ask for the missing source instead of inventing a replacement.',
    'Transforming a target does not authorize a whole-document overwrite.'
  ].join(' '),
  review: [
    'This mode reports on existing or supplied source and does not modify workspace files',
    'unless the user explicitly requests changes.'
  ].join(' '),
  diagnose: [
    'This mode diagnoses with real Tylina validation evidence, applies the smallest safe fix,',
    'and validates it unless the user explicitly requests diagnosis only.'
  ].join(' ')
}

const MUTATION_BOUNDARY_GUIDANCE = [
  'If this task will modify non-empty authored source, first classify the requested mutation',
  'as in-place continuation, explicit overwrite, or a distinct new artifact.',
  'Preserve existing content by default. Ask one concise question only when continuation and',
  'overwrite remain genuinely ambiguous and would materially change the result.'
].join(' ')

export function normalizeWorkspaceAgentSkillInvocation(
  value: unknown
): WorkspaceAgentSkillInvocation | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<WorkspaceAgentSkillInvocation>
  const normalizedId = typeof candidate.id === 'string'
    ? LEGACY_SKILL_ID_ALIASES.get(candidate.id) ?? candidate.id
    : null
  if (
    typeof normalizedId !== 'string' ||
    !SKILL_IDS.has(normalizedId) ||
    typeof candidate.target !== 'string' ||
    !SKILL_TARGETS.has(candidate.target)
  ) {
    return null
  }
  return {
    id: normalizedId as WorkspaceAgentSkillId,
    target: candidate.target as WorkspaceAgentSkillTarget
  }
}

export function getWorkspaceAgentSkillResourceIds(
  id: WorkspaceAgentSkillId
): readonly WorkspaceAgentSkillResourceId[] {
  const entrypoint = getWorkspaceAgentSkillEntrypoint(id)
  const ordered: string[] = []
  const visited = new Set<string>()
  const visiting = new Set<string>()

  const visit = (skillId: string): void => {
    if (visited.has(skillId)) return
    if (visiting.has(skillId)) {
      throw new Error(`Built-in Skill dependency cycle: ${skillId}`)
    }
    const skill = CATALOG_SKILLS.get(skillId)
    if (!skill) {
      throw new Error(`Built-in Skill is missing from catalog: ${skillId}`)
    }
    visiting.add(skillId)
    for (const dependency of skill.dependencies) visit(dependency)
    visiting.delete(skillId)
    visited.add(skillId)
    ordered.push(skillId)
  }

  visit(entrypoint.skill)
  return ordered as WorkspaceAgentSkillResourceId[]
}

export function getWorkspaceAgentSkillEntrypoint(
  id: WorkspaceAgentSkillId
): Readonly<BuiltInSkillCatalogEntrypoint> {
  const entrypoint = CATALOG_ENTRYPOINTS.get(id)
  if (!entrypoint) {
    throw new Error(`Built-in Skill entrypoint is missing from catalog: ${id}`)
  }
  return entrypoint
}

export function createWorkspaceAgentSkillInstruction(
  invocation: WorkspaceAgentSkillInvocation
): string {
  const entrypoint = getWorkspaceAgentSkillEntrypoint(invocation.id)
  const domainResourceInstruction = entrypoint.skill === 'typst-authoring'
    ? 'The typst-authoring core is already present in the Tylina MCP session instructions.'
    : [
        `Read the exact bundled ${entrypoint.skill} resource now with`,
        '`tylina_read_skill_resource` using',
        `path \`${entrypoint.skill}/SKILL.md\`, unless that exact resource was already read`,
        'in this ACP session. Do not substitute a similarly named host or global Skill;',
        'reuse the bundled resource on later turns.'
      ].join(' ')
  return [
    `Tylina built-in Skill explicitly selected by the user: ${invocation.id}.`,
    `Apply mode ${entrypoint.mode} from the bundled ${entrypoint.skill} Skill.`,
    INTENT_GUIDANCE[entrypoint.intent],
    MUTATION_BOUNDARY_GUIDANCE,
    domainResourceInstruction,
    TARGET_GUIDANCE[invocation.target],
    [
      'The user-visible prompt remains authoritative.',
      'Do not broaden the edit beyond the stated target without explaining why,',
      'and keep changes reviewable through the normal workspace files and history.'
    ].join(' ')
  ].join('\n')
}
